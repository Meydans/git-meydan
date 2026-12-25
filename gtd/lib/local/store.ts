"use client";

import { useSyncExternalStore } from "react";
import { emptyData, withChanges, type Change, type Data, type LocalProject, type LocalTask } from "./model";

// The device's copy of all tasks and projects. Screens read it and change it at once, with or
// without a network; changes wait in a queue until /api/sync has them. Kept in IndexedDB, which
// the service worker (lib/sw-source.ts) also reads to send the queue after the app is closed.

type Queued = { key: number; change: Change };
type Sync = "idle" | "syncing" | "offline" | "error" | "signed-out";
export type Local = {
  data: Data;
  // False until the first full copy has arrived: there is nothing to show yet.
  ready: boolean;
  queued: Change[];
  sync: Sync;
};

const DB_NAME = "gtd-local";
const SYNC_TAG = "gtd-sync";
const BATCH = 200;
const RETRY_MS = 30_000;
// How often to look for changes made elsewhere while the app stays open.
const POLL_MS = 5 * 60_000;

const nothing: Local = { data: emptyData(), ready: false, queued: [], sync: "idle" };
let local = nothing;
let base = emptyData();
let cursor: string | null = null;
let queue: Queued[] = [];

const listeners = new Set<() => void>();
// Changes that reached the server, for screens the server still draws.
const sentListeners = new Set<() => void>();
const tabs = typeof BroadcastChannel === "undefined" ? null : new BroadcastChannel("gtd-local");

function publish(sync: Sync = local.sync, dataChanged = true) {
  const queued = queue.map((q) => q.change);
  local = { data: dataChanged ? withChanges(base, queued) : local.data, ready: cursor !== null, queued, sync };
  listeners.forEach((listener) => listener());
}

// ---------- IndexedDB ----------

const request = <T>(req: IDBRequest<T>) =>
  new Promise<T>((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });

let opening: Promise<IDBDatabase | null> | undefined;
// Null where IndexedDB is unavailable (some private modes): the copy then lives in memory only.
function database() {
  return (opening ??= new Promise((resolve) => {
    try {
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => {
        req.result.createObjectStore("tasks", { keyPath: "id" });
        req.result.createObjectStore("projects", { keyPath: "id" });
        req.result.createObjectStore("changes", { keyPath: "key" });
        req.result.createObjectStore("meta");
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  }));
}

type Stores = Record<"tasks" | "projects" | "changes" | "meta", IDBObjectStore>;
async function write(fn: (stores: Stores) => void) {
  const db = await database();
  if (!db) return;
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(["tasks", "projects", "changes", "meta"], "readwrite");
    fn({ tasks: tx.objectStore("tasks"), projects: tx.objectStore("projects"), changes: tx.objectStore("changes"), meta: tx.objectStore("meta") });
    tx.oncomplete = () => resolve();
    tx.onerror = tx.onabort = () => reject(tx.error);
  });
}

async function read() {
  const db = await database();
  if (!db) return;
  const tx = db.transaction(["tasks", "projects", "changes", "meta"]);
  const [tasks, projects, changes, savedCursor] = await Promise.all([
    request<LocalTask[]>(tx.objectStore("tasks").getAll()),
    request<LocalProject[]>(tx.objectStore("projects").getAll()),
    request<Queued[]>(tx.objectStore("changes").getAll()),
    request<string | undefined>(tx.objectStore("meta").get("cursor")),
  ]);
  base = { tasks: new Map(tasks.map((t) => [t.id, t])), projects: new Map(projects.map((p) => [p.id, p])) };
  cursor = savedCursor ?? null;
  // Keep a change made while this was reading.
  const stored = new Set(changes.map((c) => c.key));
  queue = [...changes, ...queue.filter((q) => unsaved.has(q.key) && !stored.has(q.key))];
}

// Captures from before the app kept a local copy, still waiting in the old queue.
async function adoptOldCaptures() {
  type Old = { id: string; title: string; status: LocalTask["status"]; projectId?: string; context?: LocalTask["context"]; startDate?: string; capturedAt: string };
  if (!(await indexedDB.databases?.())?.some((d) => d.name === "gtd-offline")) return;
  const old = await request(indexedDB.open("gtd-offline"));
  const items = old.objectStoreNames.contains("captures") ? await request<Old[]>(old.transaction("captures").objectStore("captures").getAll()) : [];
  old.close();
  await change(...items.map(({ id, capturedAt, ...fields }): Change => ({ entity: "task", op: "create", id, at: capturedAt, fields })));
  indexedDB.deleteDatabase("gtd-offline");
}

// ---------- Changes ----------

let lastKey = 0;
const unsaved = new Set<number>();

// Applies changes on screen right away, saves them, and starts sending them.
export async function change(...changes: Change[]) {
  if (changes.length === 0) return;
  const added = changes.map((c) => ({ key: (lastKey = Math.max(lastKey + 1, Date.now() * 1000)), change: c }));
  for (const { key } of added) unsaved.add(key);
  queue = [...queue, ...added];
  publish();
  try {
    await write(({ changes: store }) => added.forEach((q) => store.put(q)));
    tabs?.postMessage("changed");
  } finally {
    for (const { key } of added) unsaved.delete(key);
    void sync();
  }
}

// Asks the browser to send the queue once there is a network, even if the app is closed by then.
async function sendLater() {
  if (queue.length === 0) return;
  try {
    const registration = (await navigator.serviceWorker?.getRegistration()) as (ServiceWorkerRegistration & { sync?: { register(tag: string): Promise<void> } }) | undefined;
    await registration?.sync?.register(SYNC_TAG);
  } catch {
    // Not supported: the app syncs whenever it's open.
  }
}

// ---------- Sync ----------

type SyncResponse = {
  results: { id: string; result: "applied" | "gone" | "rejected"; error?: string }[];
  cursor: string;
  reset: boolean;
  tasks: LocalTask[];
  projects: LocalProject[];
  deleted: { entity: "task" | "project"; id: string }[];
};

let onRefused: (count: number) => void = () => {};
let onSignedOut: () => void = () => {};

async function exchange(batch: Queued[]): Promise<"ok" | "invalid" | "signed-out"> {
  const res = await fetch("/api/sync", {
    method: "POST",
    headers: { "content-type": "application/json" },
    credentials: "same-origin",
    body: JSON.stringify({ since: cursor, now: new Date().toISOString(), changes: batch.map((q) => q.change) }),
  });
  if (res.status === 401) return "signed-out";
  if (res.status === 400 && batch.length) return "invalid";
  if (!res.ok) throw new Error(`sync failed: ${res.status}`);
  const body: SyncResponse = await res.json();
  if (!started) return "ok"; // Signed out meanwhile: don't bring the data back.

  const next = body.reset ? emptyData() : { tasks: new Map(base.tasks), projects: new Map(base.projects) };
  for (const t of body.tasks) next.tasks.set(t.id, t);
  for (const p of body.projects) next.projects.set(p.id, p);
  for (const d of body.deleted) (d.entity === "task" ? next.tasks : next.projects).delete(d.id);
  const sent = new Set(batch.map((q) => q.key));
  const news = body.reset || batch.length > 0 || body.tasks.length > 0 || body.projects.length > 0 || body.deleted.length > 0;
  base = next;
  cursor = body.cursor;
  queue = queue.filter((q) => !sent.has(q.key));
  publish("syncing", news);
  await write((stores) => {
    if (body.reset) {
      stores.tasks.clear();
      stores.projects.clear();
    }
    for (const t of body.tasks) stores.tasks.put(t);
    for (const p of body.projects) stores.projects.put(p);
    for (const d of body.deleted) stores[d.entity === "task" ? "tasks" : "projects"].delete(d.id);
    for (const key of sent) stores.changes.delete(key);
    stores.meta.put(body.cursor, "cursor");
  });
  if (news) tabs?.postMessage("changed");
  const refused = body.results.filter((r) => r.result === "rejected").length;
  if (refused) onRefused(refused);
  if (batch.length) sentListeners.forEach((listener) => listener());
  return "ok";
}

async function syncAll() {
  let size = BATCH;
  do {
    const batch = queue.slice(0, size);
    const outcome = await exchange(batch);
    if (outcome === "signed-out") {
      // Someone else may sign in next: leave only the unsent changes on the device.
      base = emptyData();
      cursor = null;
      publish("signed-out");
      await write((stores) => {
        stores.tasks.clear();
        stores.projects.clear();
        stores.meta.clear();
      });
      onSignedOut();
      return;
    }
    if (outcome === "invalid") {
      // One malformed change must not hold up the rest: find it one by one and drop it.
      if (size > 1) {
        size = 1;
        continue;
      }
      queue = queue.filter((q) => q.key !== batch[0].key);
      await write(({ changes: store }) => store.delete(batch[0].key));
      publish();
      onRefused(1);
    }
  } while (queue.length > 0);
  lastSync = Date.now();
  publish("idle", false);
}

let lastSync = 0;
let running: Promise<void> | null = null;
let again = false;

// Sends the queue and fetches what changed. A call during a sync makes it run once more.
export function sync(): Promise<void> {
  if (!started || local.sync === "signed-out") return Promise.resolve();
  if (running) {
    again = true;
    return running;
  }
  const work = async () => {
    if (!navigator.onLine) {
      publish("offline", false);
      return sendLater();
    }
    try {
      do {
        again = false;
        await (navigator.locks ? navigator.locks.request("gtd-sync", syncAll) : syncAll());
      } while (again && started);
    } catch {
      publish(navigator.onLine ? "error" : "offline", false);
      await sendLater();
    }
  };
  running = work().finally(() => {
    running = null;
  });
  return running;
}

// ---------- Lifecycle ----------

let started = false;
let loading: Promise<void> | undefined;

// Loads the copy and keeps it in sync while the app is open. Safe to call again.
export function start(handlers: { refused: (count: number) => void; signedOut: () => void }) {
  onRefused = handlers.refused;
  onSignedOut = handlers.signedOut;
  if (started) return;
  started = true;
  if (local.sync === "signed-out") publish("idle", false);
  if (!loading) {
    window.addEventListener("online", () => void sync());
    window.addEventListener("offline", () => publish("offline", false));
    document.addEventListener("visibilitychange", () => document.visibilityState === "visible" && void sync());
    setInterval(() => {
      if (document.visibilityState === "visible" && (queue.length > 0 || Date.now() - lastSync > POLL_MS)) void sync();
    }, RETRY_MS);
    tabs?.addEventListener("message", () => void read().then(() => publish()));
  }
  loading = read().then(() => publish()).then(adoptOldCaptures).catch(() => {});
  void loading.then(sync);
}

// Removes everything from the device, on sign-out.
export async function clear() {
  started = false;
  base = emptyData();
  cursor = null;
  queue = [];
  publish("idle");
  await write((stores) => Object.values(stores).forEach((store) => store.clear())).catch(() => {});
}

export function onSent(listener: () => void) {
  sentListeners.add(listener);
  return () => void sentListeners.delete(listener);
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};

export const getLocal = () => local;
export const useLocal = () => useSyncExternalStore(subscribe, getLocal, () => nothing);
