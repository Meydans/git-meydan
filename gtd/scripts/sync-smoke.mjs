// End-to-end check of POST /api/sync against a running instance: two "devices" and the REST API
// change the same data. Creates and then deletes its own test rows.
// Usage: node scripts/sync-smoke.mjs http://localhost:3000 "$API_TOKEN"
import { randomUUID } from "node:crypto";

const [base, token] = process.argv.slice(2);
if (!base || !token) throw new Error("usage: sync-smoke.mjs BASE_URL TOKEN");
let passed = 0, failed = 0;
const check = (name, ok, seen) => {
  if (ok) passed++; else failed++;
  console.log(`  ${ok ? "ok  " : "FAIL"} ${name}${ok || seen === undefined ? "" : ` -> ${JSON.stringify(seen)}`}`);
};
const call = async (method, path, body, auth = token) => {
  const res = await fetch(base + path, { method, headers: { "content-type": "application/json", authorization: `Bearer ${auth}` }, body: body && JSON.stringify(body) });
  return { status: res.status, body: await res.json().catch(() => null) };
};
const ago = (minutes) => new Date(Date.now() - minutes * 60_000).toISOString();
const sync = async (since, changes = [], now = new Date().toISOString()) => (await call("POST", "/api/sync", { since, now, changes })).body;
const task = (op, id, fields, at = ago(0)) => ({ entity: "task", op, id, at, ...(fields && { fields }) });

const [project, parent, child, solo, late] = Array.from({ length: 5 }, () => randomUUID());

console.log("access and first sync");
check("wrong token -> 401", (await call("POST", "/api/sync", { since: null, now: ago(0) }, "nope")).status === 401);
check("bad request -> 400", (await call("POST", "/api/sync", { since: "x", now: ago(0) })).status === 400);
check("server-managed fields refused", (await call("POST", "/api/sync", { since: null, now: ago(0), changes: [task("create", solo, { title: "x", completedAt: ago(0) })] })).status === 400);
const first = await sync(null);
check("first sync is a full copy", first.reset === true && Array.isArray(first.tasks) && /^\d+$/.test(first.cursor));

console.log("push");
const made = [
  { entity: "project", op: "create", id: project, at: ago(60), fields: { name: "בדיקת סנכרון" } },
  task("create", parent, { title: "הורה", projectId: project, status: "next" }, ago(60)),
  task("create", child, { title: "ילד", parentId: parent }, ago(60)),
  task("create", solo, { title: "לבד", notes: "א" }, ago(60)),
];
let r = await sync(first.cursor, made);
check("creates applied in order", r.results.every((x) => x.result === "applied"), r.results);
check("only the changes come back", r.reset === false && r.tasks.length >= 3 && r.projects.some((p) => p.id === project), r.tasks.length);
const kid = r.tasks.find((t) => t.id === child);
check("server rules applied (project inherited, never in inbox)", kid.projectId === project && kid.status === "next", kid);
await sync(r.cursor, made);
check("re-sending creates changes nothing", (await sync(null)).tasks.filter((t) => [parent, child, solo].includes(t.id)).length === 3);
let cursor = (await sync(r.cursor)).cursor;

console.log("conflicts, per field");
await call("PATCH", `/api/tasks/${solo}`, { title: "שם חדש מהשרת" });
r = await sync(cursor, [task("update", solo, { title: "שם ישן מהטלפון", notes: "ב" }, ago(30))]);
let row = r.tasks.find((t) => t.id === solo);
check("later edit wins, the other field still applies", row.title === "שם חדש מהשרת" && row.notes === "ב", row);
check("the device is told what was ignored", r.results[0].ignored.join() === "title", r.results);
r = await sync(cursor, [task("update", solo, { title: "הכי חדש" })]);
check("a newer device edit wins", r.tasks.find((t) => t.id === solo).title === "הכי חדש");
const slow = (m) => new Date(Date.now() - (m + 120) * 60_000).toISOString();
r = await sync(cursor, [task("update", solo, { title: "משעון מפגר" }, slow(0))], slow(0));
check("a phone clock 2 hours behind doesn't lose the edit", r.tasks.find((t) => t.id === solo).title === "משעון מפגר");

console.log("offline completion");
const doneAt = ago(20);
r = await sync(cursor, [task("update", parent, { status: "done" }, doneAt)]);
const done = r.tasks.filter((t) => [parent, child].includes(t.id));
check("completing a parent brings its subtask along", done.length === 2 && done.every((t) => t.status === "done"), done);
check("completion keeps the offline time", Math.abs(Date.parse(done.find((t) => t.id === parent).completedAt) - Date.parse(doneAt)) < 5000, done);

console.log("rules and deletions");
r = await sync(cursor, [task("update", solo, { startDate: "2026-05-02", dueDate: "2026-05-01" }), task("update", solo, { notes: "ג" })]);
check("a broken rule is rejected, the rest continues", r.results[0].result === "rejected" && r.results[1].result === "applied", r.results);
cursor = r.cursor;
await call("DELETE", `/api/tasks/${parent}`);
r = await sync(cursor, [task("update", child, { title: "מאוחר מדי" }), task("create", child, { title: "ילד", parentId: parent })]);
check("deleting a parent reports both deletions", [parent, child].every((id) => r.deleted.some((d) => d.id === id)), r.deleted);
check("deletion wins, nothing comes back to life", r.results.every((x) => x.result === "gone"), r.results);
await call("DELETE", `/api/projects/${project}`);
r = await sync(cursor, [task("create", late, { title: "נוספה בלי רשת", projectId: project })]);
check("a task for a deleted project is kept, without it", r.tasks.find((t) => t.id === late)?.projectId === null, r);
r = await sync("999999999999999");
check("cursor from the future -> full copy", r.reset === true && !r.tasks.some((t) => t.id === parent));

r = await sync(null, [task("delete", solo), task("delete", late)]);
check("deleting from the device", ![solo, late].some((id) => r.tasks.some((t) => t.id === id)));
console.log(`passed=${passed} failed=${failed}`);
process.exit(failed ? 1 : 0);
