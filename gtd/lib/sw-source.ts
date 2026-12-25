// Source of the service worker, served by app/sw.js/route.ts with a per-build version,
// so each deploy installs a fresh worker and re-caches the offline screen with its code.

export function serviceWorkerSource(version: string) {
  return `// GTD service worker, build ${version}
const VERSION = ${JSON.stringify(version)};
const CACHE = "gtd-" + VERSION;
// Pages are cached per build too: their HTML references this build's scripts.
const PAGES = "gtd-pages-" + VERSION;
const OFFLINE_URL = "/offline";
const SYNC_TAG = "gtd-sync";
const MAX_PAGES = 80;
// The main lists, refreshed in the background so they're current when the network is gone.
const WARM_URLS = ["/inbox", "/next", "/waiting", "/scheduled", "/deferred", "/someday", "/done", "/projects"];
// App pages worth keeping for offline reading. Everything else (login, OAuth, API) is never cached.
const CACHEABLE = ["/inbox", "/next", "/waiting", "/scheduled", "/deferred", "/someday", "/done", "/projects", "/tasks"];
// The lists are drawn from the device's own copy of the data (lib/local/store.ts), so their page is
// only a shell: it opens straight from the cache and refreshes in the background.
const SHELLS = ["/inbox", "/next", "/waiting", "/scheduled", "/deferred", "/someday", "/done"];
const isCacheable = (path) => CACHEABLE.some((prefix) => path === prefix || path.startsWith(prefix + "/"));

// Caches the scripts and styles a page's HTML refers to, those not cached yet.
async function cacheAssets(html) {
  const cache = await caches.open(CACHE);
  const assets = [...new Set(html.match(/\\/_next\\/static\\/[^"'\\s)\\\\]+/g) || [])];
  await Promise.all(assets.map(async (url) => (await cache.match(url)) || cache.add(url)));
}

// Cache the offline screen together with the scripts and styles it needs to run.
async function precache() {
  const cache = await caches.open(CACHE);
  const res = await fetch(OFFLINE_URL, { cache: "no-store" });
  await cacheAssets(await res.clone().text());
  await cache.put(OFFLINE_URL, res);
  await cache.addAll(["/icons/icon-192.png", "/manifest.webmanifest"]);
}

// Stores a page for offline reading. A redirect means the session ended: drop what's cached.
async function storePage(request, response) {
  // (A navigation's redirect is opaque: it has a type but no URL.)
  if (response.type === "opaqueredirect" || response.redirected || new URL(response.url).pathname === "/login") {
    await caches.delete(PAGES);
    return;
  }
  const type = response.headers.get("content-type") || "";
  if (!response.ok || !type.includes("text/html")) return;
  const cache = await caches.open(PAGES);
  const path = new URL(request.url).pathname;
  // A shell is of no use without its scripts and styles: have them all before keeping it.
  if (SHELLS.includes(path)) await cacheAssets(await response.clone().text());
  await cache.put(SHELLS.includes(path) ? path : request, response);
  const keys = (await cache.keys()).filter((key) => !SHELLS.includes(new URL(key.url).pathname));
  await Promise.all(keys.slice(0, Math.max(0, keys.length - MAX_PAGES)).map((key) => cache.delete(key)));
}

async function warmPages() {
  await Promise.all(
    WARM_URLS.map((url) =>
      fetch(url, { credentials: "same-origin" })
        .then((response) => storePage(new Request(url), response))
        .catch(() => {}),
    ),
  );
}

// Marks a page served from the cache so the app can show it as a read-only snapshot.
async function markCached(response) {
  const html = await response.text();
  const marked = html.replace("</head>", '<meta name="gtd-from-cache" content="1"></head>');
  return new Response(marked, { status: 200, headers: { "content-type": "text/html; charset=utf-8" } });
}

async function offlinePage(request) {
  const url = new URL(request.url);
  const cache = await caches.open(PAGES);
  // Exact URL first (filters included), then the same page without its query string.
  const opts = { ignoreVary: true };
  const cached = (await cache.match(request, opts)) || (await cache.match(url.origin + url.pathname, opts));
  return cached ? markCached(cached) : caches.match(OFFLINE_URL);
}

self.addEventListener("install", (event) => {
  event.waitUntil(precache().then(() => warmPages()).then(() => self.skipWaiting()));
});

self.addEventListener("message", (event) => {
  if (event.data === "warm") event.waitUntil(warmPages());
  if (event.data === "clear-pages") event.waitUntil(caches.delete(PAGES));
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith("gtd-") && k !== CACHE && k !== PAGES).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  const url = new URL(request.url);
  if (request.method !== "GET" || url.origin !== self.location.origin) return;

  // Pages: network first, keeping a copy of app pages; with no network, the last copy or the offline screen.
  if (request.mode === "navigate") {
    if (SHELLS.includes(url.pathname)) {
      const fresh = fetch(request).then(async (response) => {
        await storePage(request, response.clone()).catch(() => {});
        return response;
      });
      event.waitUntil(fresh.catch(() => {}));
      event.respondWith(
        caches.open(PAGES)
          .then((cache) => cache.match(url.pathname, { ignoreVary: true }))
          .then((shell) => shell || fresh)
          .catch(() => caches.match(OFFLINE_URL)),
      );
      return;
    }
    const cacheable = isCacheable(url.pathname);
    event.respondWith(
      fetch(request)
        .then((response) => {
          if (cacheable) event.waitUntil(storePage(request, response.clone()));
          return response;
        })
        .catch(() => (cacheable ? offlinePage(request) : caches.match(OFFLINE_URL))),
    );
    return;
  }

  // Build assets are content-hashed and immutable, so cache-first is safe.
  if (url.pathname.startsWith("/_next/static/")) {
    event.respondWith(
      caches.open(CACHE).then(async (cache) => {
        const cached = await cache.match(request);
        if (cached) return cached;
        const response = await fetch(request);
        if (response.ok) cache.put(request, response.clone());
        return response;
      }),
    );
  }
});

// ---------- Background Sync: sends changes made offline after the app was closed ----------

function openLocal() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open("gtd-local");
    // Nothing here creates the database: without it there is nothing to send.
    req.onupgradeneeded = () => req.transaction.abort();
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => resolve(null);
  });
}

const read = (db, store, method, arg) =>
  new Promise((resolve, reject) => {
    const req = db.transaction(store).objectStore(store)[method](arg);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });

// Only sends. The app keeps the changes until its own next sync, which may send them again:
// the server ignores what it already has.
async function sendChanges() {
  const db = await openLocal();
  if (!db) return;
  try {
    const cursor = (await read(db, "meta", "get", "cursor")) ?? null;
    const changes = (await read(db, "changes", "getAll")).map((row) => row.change);
    for (let i = 0; i < changes.length; i += 200) {
      const res = await fetch("/api/sync", {
        method: "POST",
        headers: { "content-type": "application/json" },
        credentials: "same-origin",
        body: JSON.stringify({ since: cursor, now: new Date().toISOString(), changes: changes.slice(i, i + 200) }),
      });
      // Signed out, or refused: the app deals with it when it's opened again.
      if (res.status >= 400 && res.status < 500) return;
      if (!res.ok) throw new Error("sync failed: " + res.status);
    }
  } finally {
    db.close();
  }
}

self.addEventListener("sync", (event) => {
  if (event.tag === SYNC_TAG) event.waitUntil(sendChanges());
});
`;
}
