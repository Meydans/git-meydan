// Holds the device's rules (lib/local) against the server's (triggers and lib/queries.ts): random
// data and random changes go through both, and every field, list and count must match.
// EMPTIES the tasks and projects tables, so it only runs against a local database.
// Usage: DATABASE_URL=postgres://...@localhost/... node scripts/local-parity.mjs [seed]
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import { registerHooks } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { isDeepStrictEqual } from "node:util";

const root = join(import.meta.dirname, "..");
// Resolves "@/x" and extensionless imports the way the app's bundler does.
registerHooks({
  resolve(specifier, context, next) {
    const local = specifier.startsWith("@/") ? join(root, specifier.slice(2)) : specifier.startsWith(".") && context.parentURL ? join(dirname(fileURLToPath(context.parentURL)), specifier) : null;
    const file = local && [local, `${local}.ts`, join(local, "index.ts")].find((f) => /\.\w+$/.test(f) && existsSync(f));
    return file ? { url: pathToFileURL(file).href, shortCircuit: true } : next(specifier, context);
  },
});

const url = new URL(process.env.DATABASE_URL);
if (!["localhost", "127.0.0.1"].includes(url.hostname)) throw new Error("local databases only");

const { db } = await import("@/db/index.ts");
const { sql } = await import("drizzle-orm");
const queries = await import("@/lib/queries.ts");
const { sync, syncRequest } = await import("@/lib/sync.ts");
const { reviewQueue } = await import("@/lib/review.ts");
const { projectFocus } = await import("@/lib/next-action.ts");
const { withChanges } = await import("@/lib/local/model.ts");
const lists = await import("@/lib/local/lists.ts");
const { addDays, todayInIsrael } = await import("@/lib/labels.ts");

const seed = Number(process.argv[2] ?? Date.now() % 1e6);
let state = seed;
const random = () => ((state = (state * 1103515245 + 12345) % 2147483648) / 2147483648);
const pick = (items) => items[Math.floor(random() * items.length)];
const maybe = (chance, value) => (random() < chance ? value() : null);
const today = todayInIsrael();
const statuses = ["inbox", "next", "next", "waiting", "someday", "done"];
const contexts = [null, "@focus", "@quick", "@out", "@home"];

const json = (value) => JSON.parse(JSON.stringify(value));
const load = (r) => ({ tasks: new Map(json(r.tasks).map((t) => [t.id, t])), projects: new Map(json(r.projects).map((p) => [p.id, p])) });
const ids = (rows) => rows.map((t) => t.id);
let checks = 0;
const same = (actual, expected, what) => {
  checks++;
  if (isDeepStrictEqual(actual, expected)) return;
  // Name only what differs: the full data is too long to read.
  const keys = [...new Set([...Object.keys(actual), ...Object.keys(expected)])].filter((k) => !isDeepStrictEqual(actual[k], expected[k]));
  for (const k of keys.slice(0, 5)) console.error("device:", actual[k], "server:", expected[k]);
  throw new Error(`${what} (seed ${seed}): ${keys.length} differ`);
};

for (let round = 0; round < 12; round++) {
  await db.execute(sql`truncate tasks, projects, sync_changes`);
  // Distinct times, so orders by time have one right answer.
  let clock = Math.floor(Date.now() / 1000) * 1000 + 400 - 3 * 864e5;
  const at = () => new Date((clock += 1000)).toISOString();
  const send = (since, changes) => sync(syncRequest.parse({ since, now: new Date().toISOString(), changes: json(changes) }));

  const projects = Array.from({ length: 5 }, (_, i) => ({ entity: "project", op: "create", id: randomUUID(), at: at(), fields: {
    name: `p${i}`, status: pick(["active", "active", "someday", "done", "dropped"]), sequential: random() < 0.5, reviewCadenceDays: pick([1, 7, 30]),
    lastReviewedAt: maybe(0.6, () => new Date(Date.now() - random() * 20 * 864e5)), stallAcknowledged: random() < 0.3,
  } }));
  const dates = () => {
    const startDate = maybe(0.4, () => addDays(today, Math.floor(random() * 8) - 4));
    return { startDate, dueDate: maybe(0.4, () => addDays(startDate ?? today, Math.floor(random() * 6))) };
  };
  const top = Array.from({ length: 30 }, (_, i) => ({ entity: "task", op: "create", id: randomUUID(), at: at(), fields: {
    title: `task ${i} ${pick(["Alpha", "beta", "50%", "a_b"])}`, notes: maybe(0.3, () => "note ALPHA"), status: pick(statuses), context: pick(contexts), sequential: random() < 0.5,
    projectId: maybe(0.7, () => pick(projects).id), ...dates(),
  } }));
  const subs = Array.from({ length: 30 }, (_, i) => ({ entity: "task", op: "create", id: randomUUID(), at: at(), fields: {
    title: `sub ${i}`, status: pick(statuses), context: pick(contexts), parentId: pick(top).id, ...dates(),
  } }));
  const first = await send(null, [...projects, ...top, ...subs]);
  assert.ok(first.results.every((r) => r.result === "applied"));
  const base = load(first);

  // The same edits, made on the device and sent to the server.
  const all = [...top, ...subs].map((t) => t.id);
  const edits = Array.from({ length: 80 }, () => {
    const id = pick(all);
    const roll = random();
    if (roll > 0.8) {
      const project = pick(projects).id;
      if (roll > 0.98) return { entity: "project", op: "delete", id: project, at: at() };
      if (roll > 0.95) return { entity: "project", op: "create", id: randomUUID(), at: at(), fields: { name: "new project" } };
      return { entity: "project", op: "update", id: project, at: at(), fields: pick([{ status: pick(["active", "someday", "dropped"]) }, { sequential: random() < 0.5 }, { outcome: "z" }, { reviewCadenceDays: 3 }, { lastReviewedAt: new Date().toISOString(), stallAcknowledged: random() < 0.5 }]) };
    }
    if (roll < 0.08) return { entity: "task", op: "delete", id, at: at() };
    if (roll < 0.2) return { entity: "task", op: "create", id: randomUUID(), at: at(), fields: { title: "new", status: pick(statuses), projectId: pick(projects).id } };
    return { entity: "task", op: "update", id, at: at(), fields: pick([
      { status: pick(statuses) }, { status: "done" }, { status: "next" }, { context: pick(contexts) }, { notes: "x" }, { projectId: maybe(0.8, () => pick(projects).id) }, { sequential: random() < 0.5 },
      // Some of these break a rule (dates, nesting): both sides must refuse them.
      { parentId: pick([...all, null, null]) }, { parentId: pick(all) }, dates(), { startDate: addDays(today, 3) }, { dueDate: addDays(today, -1) },
    ]) };
  });
  const device = withChanges(base, edits);
  await send(first.cursor, edits);
  const server = load(await send(null, []));

  // createdAt of new rows and positions are the server's to set; updatedAt is its own clock.
  // Change times shift by the request's few milliseconds (clock correction), hence whole seconds.
  const second = (time) => time && time.slice(0, 19);
  const comparable = (data) => Object.fromEntries([...data.tasks].sort(([a], [b]) => (a < b ? -1 : 1)).map(([id, t]) => [id, { ...t, position: null, updatedAt: null, createdAt: second(t.createdAt), completedAt: second(t.completedAt) }]));
  same(comparable(device), comparable(server), "rows after the same edits");
  const comparableProjects = (data) => Object.fromEntries([...data.projects].sort(([a], [b]) => (a < b ? -1 : 1)).map(([id, p]) => [id, { ...p, updatedAt: null, createdAt: null }]));
  same(comparableProjects(device), comparableProjects(server), "projects after the same edits");

  const ix = lists.indexOf(server);
  const filters = [{}, { context: "@out" }, { context: "none" }, { q: "ALPHA" }, { q: "%" }, { q: "a_b" }, { projectId: projects[0].id }, { projectId: projects[1].id, context: "@quick" }];
  for (const list of ["inbox", "next", "waiting", "scheduled", "deferred", "someday", "done"])
    for (const f of filters) {
      const [mine, theirs] = [ids(lists.listTasks(ix, list, f)), ids(await queries.listTasks(list, f))];
      // Done is ordered by the server's clock at the time of sync: rows written together tie.
      same(list === "done" ? mine.sort() : mine, list === "done" ? theirs.sort() : theirs, `${list} ${JSON.stringify(f)}`);
    }
  const numbers = lists.shellNumbers(server);
  const { counts, overdue } = await queries.listCounts(today);
  same([numbers.counts, numbers.overdue], [counts, overdue], "counts");
  same(ids(lists.projectStates(server).filter((p) => p.needsReview)).sort(), ids(await reviewQueue()).sort(), "review queue");
  same(numbers.reviewDue, (await reviewQueue()).length, "review count");
  const rows = [...server.projects.values()];
  const focus = await projectFocus(rows);
  for (const p of rows) same(lists.projectCleared(server, p.id), !focus.get(p.id).nextAction, "project cleared");
}
await db.execute(sql`truncate tasks, projects, sync_changes`);
console.log(`parity: ${checks} comparisons match (seed ${seed})`);
process.exit(0);
