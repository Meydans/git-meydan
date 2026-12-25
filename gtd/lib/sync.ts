import { and, eq, getTableColumns, gte, inArray, sql } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { projects, syncChanges, tasks } from "@/db/schema";
import { taskRuleMessage } from "./pg";
import { projectUpdate, taskUpdate } from "./validation";

// Two-way sync for devices that keep their own copy of the data. A device sends the changes it
// made since its last sync and gets back everything that changed on the server, by anyone.
//
// Conflicts are settled per field: the latest edit wins, by when it was made, not when it
// arrived. A deletion always wins. Re-sending changes is harmless, so a device just retries.

const position = z.number().finite();
const taskFields = taskUpdate.extend({ position: position.optional() });
const projectFields = projectUpdate.extend({
  lastReviewedAt: z.coerce.date().nullable().optional(),
  stallAcknowledged: z.boolean().optional(),
});

const at = z.iso.datetime({ offset: true });
const base = { id: z.uuid(), at };
const change = z.union([
  z.strictObject({ ...base, entity: z.literal("task"), op: z.literal("create"), fields: taskFields.required({ title: true }) }),
  z.strictObject({ ...base, entity: z.literal("task"), op: z.literal("update"), fields: taskFields }),
  z.strictObject({ ...base, entity: z.literal("project"), op: z.literal("create"), fields: projectFields.required({ name: true }) }),
  z.strictObject({ ...base, entity: z.literal("project"), op: z.literal("update"), fields: projectFields }),
  z.strictObject({ ...base, entity: z.enum(["task", "project"]), op: z.literal("delete") }),
]);

export const syncRequest = z.strictObject({
  // The cursor from the previous sync; null fetches everything.
  since: z.string().regex(/^\d{1,19}$/).nullable(),
  // The device's clock now, to correct change times when it runs fast or slow.
  now: at,
  changes: z.array(change).max(200).default([]),
});

type Change = z.infer<typeof change>;
export type ChangeResult =
  // ignored: fields that someone changed later, so the server's value stays.
  | { id: string; result: "applied"; ignored: string[] }
  // The item no longer exists.
  | { id: string; result: "gone" }
  // The change breaks a rule (dates, nesting); the server's version stands.
  | { id: string; result: "rejected"; error: string };

const tables = { task: tasks, project: projects };

async function applyChange(c: Change, time: Date): Promise<ChangeResult> {
  const table = tables[c.entity];
  return db.transaction(async (tx) => {
    // The triggers read this: it dates the change (migration 0008).
    await tx.execute(sql`select set_config('gtd.change_time', ${time.toISOString()}, true)`);
    if (c.op === "delete") {
      await tx.delete(table).where(eq(table.id, c.id));
      return { id: c.id, result: "applied", ignored: [] };
    }
    // A project deleted meanwhile shouldn't cost the task: keep it, without a project.
    if (c.entity === "task" && c.fields.projectId) {
      const [project] = await tx.select({ id: projects.id }).from(projects).where(eq(projects.id, c.fields.projectId));
      if (!project) c.fields.projectId = null;
    }
    if (c.op === "create") {
      const [known] = await tx.select({ deleted: syncChanges.deleted }).from(syncChanges).where(and(eq(syncChanges.entity, c.entity), eq(syncChanges.id, c.id)));
      if (known?.deleted) return { id: c.id, result: "gone" };
      const row = { ...c.fields, id: c.id, createdAt: time };
      await (c.entity === "task" ? tx.insert(tasks).values(row as typeof tasks.$inferInsert) : tx.insert(projects).values(row as typeof projects.$inferInsert)).onConflictDoNothing();
      return { id: c.id, result: "applied", ignored: [] };
    }
    // Lock the row first, so the field times can't change between the check and the write.
    const [row] = await tx.select({ id: table.id }).from(table).where(eq(table.id, c.id)).for("update");
    if (!row) return { id: c.id, result: "gone" };
    const [tracked] = await tx.select({ times: syncChanges.fieldTimes }).from(syncChanges).where(and(eq(syncChanges.entity, c.entity), eq(syncChanges.id, c.id)));
    const columns: Record<string, { name: string }> = getTableColumns(table);
    const isLater = (field: string) => {
      const changed = tracked?.times[columns[field].name];
      return !changed || new Date(changed) <= time;
    };
    const entries = Object.entries(c.fields).filter(([, value]) => value !== undefined);
    const wins = entries.filter(([field]) => isLater(field));
    if (wins.length) await tx.update(table).set(Object.fromEntries(wins)).where(eq(table.id, c.id));
    return { id: c.id, result: "applied", ignored: entries.filter(([field]) => !isLater(field)).map(([field]) => field) };
  });
}

async function push(changes: Change[], deviceNow: string) {
  const received = Date.now();
  const skew = received - Date.parse(deviceNow);
  const results: ChangeResult[] = [];
  // In order and one at a time: a task may belong to a project created just before it.
  for (const c of changes) {
    const time = new Date(Math.min(Date.parse(c.at) + skew, received));
    try {
      results.push(await applyChange(c, time));
    } catch (error) {
      const message = taskRuleMessage(error);
      if (!message) throw error;
      results.push({ id: c.id, result: "rejected", error: message });
    }
  }
  return results;
}

async function pull(since: string | null) {
  return db.transaction(
    async (tx) => {
      const [snapshot] = await tx.execute<{ xmin: string; xmax: string }>(
        sql`select pg_snapshot_xmin(s)::text as xmin, pg_snapshot_xmax(s)::text as xmax from pg_current_snapshot() s`,
      );
      // A cursor from the future means the database was restored: start over.
      const reset = since === null || BigInt(since) > BigInt(snapshot.xmax);
      const changed = await tx.select({ entity: syncChanges.entity, id: syncChanges.id, deleted: syncChanges.deleted })
        .from(syncChanges)
        .where(reset ? eq(syncChanges.deleted, false) : gte(syncChanges.xid, BigInt(since)));
      const ids = (entity: "task" | "project") => changed.filter((c) => c.entity === entity && !c.deleted).map((c) => c.id);
      const [taskIds, projectIds] = [ids("task"), ids("project")];
      return {
        cursor: snapshot.xmin,
        // True: drop the local copy and replace it with this response.
        reset,
        projects: projectIds.length ? await tx.select().from(projects).where(inArray(projects.id, projectIds)) : [],
        tasks: taskIds.length ? await tx.select().from(tasks).where(inArray(tasks.id, taskIds)) : [],
        deleted: changed.filter((c) => c.deleted).map(({ entity, id }) => ({ entity, id })),
      };
    },
    { isolationLevel: "repeatable read", accessMode: "read only" },
  );
}

export async function sync({ since, now, changes }: z.infer<typeof syncRequest>) {
  const results = await push(changes, now);
  return { results, ...(await pull(since)) };
}
