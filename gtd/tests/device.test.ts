import assert from "node:assert/strict";
import { test } from "node:test";
import { emptyData, withChanges, type Change } from "../lib/local/model.ts";
import { taskFromShared } from "../lib/local/shared-text.ts";
import { snapshotOf } from "../lib/local/snapshot.ts";

const at = "2026-01-01T08:00:00.000Z";
let second = 0;
const task = (id: string, fields: object): Change => ({ entity: "task", op: "create", id, at: at.replace("00.000", `${String(second++).padStart(2, "0")}.000`), fields: { title: id, status: "next", ...fields } });

test("the widget lists actions, and deferred ones return on their day", () => {
  const data = withChanges(emptyData(), [
    task("plain", { context: "@quick" }),
    task("parent", { sequential: true }),
    task("step 1", { parentId: "parent" }),
    task("step 2", { parentId: "parent" }),
    task("later", { startDate: "2026-01-06" }),
    task("inbox", { status: "inbox" }),
  ]);
  const { days } = snapshotOf(data, "2026-01-05");
  assert.equal(days.length, 7);
  assert.deepEqual(days[0].next, [{ id: "plain", title: "plain", context: "קצר" }, { id: "step 1", title: "step 1", context: null }]);
  assert.deepEqual(days[1].next.map((t) => t.id), ["plain", "step 1", "later"]);
});

test("the reminder covers due, overdue and returning tasks, and is silent otherwise", () => {
  const data = withChanges(emptyData(), [task("due", { dueDate: "2026-01-06" }), task("back", { status: "waiting", startDate: "2026-01-07" }), task("done", { status: "done", dueDate: "2026-01-06" })]);
  const { days } = snapshotOf(data, "2026-01-05");
  assert.equal(days[0].reminder, null);
  assert.deepEqual(days[1].reminder, { title: "משימה אחת להיום", lines: ["היום: due"], path: "/scheduled" });
  assert.deepEqual(days[2].reminder?.lines, ["באיחור: due", "חוזר היום: back"]);
});

test("shared text becomes a short title with the rest in the notes", () => {
  assert.deepEqual(taskFromShared({ text: "לקנות חלב" }), { title: "לקנות חלב", notes: null });
  assert.deepEqual(taskFromShared({ text: "https://www.ynet.co.il/a/b", subject: "כתבה" }), { title: "כתבה", notes: "https://www.ynet.co.il/a/b" });
  assert.deepEqual(taskFromShared({ text: "https://www.ynet.co.il/a/b" }), { title: "קישור מ־ynet.co.il", notes: "https://www.ynet.co.il/a/b" });
  assert.deepEqual(taskFromShared({ text: "שורה\nעוד https://x.com" }), { title: "שורה", notes: "שורה\nעוד https://x.com" });
  assert.equal(taskFromShared({ text: "  " }), null);
  assert.equal(taskFromShared({ text: "א".repeat(300) })?.title.length, 120);
});
