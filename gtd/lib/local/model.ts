import type { Project, Task } from "@/db/schema";

// The device's own copy of the data, and what a change does to it. Pure functions, so tests can
// hold them against the server: the rules here mirror the triggers in db/migrations.

// Rows as they arrive in JSON: timestamps are ISO strings.
type Json<T> = { [K in keyof T]: T[K] extends Date ? string : T[K] extends Date | null ? string | null : T[K] };
export type LocalTask = Json<Task>;
export type LocalProject = Json<Project>;
export type Data = { tasks: Map<string, LocalTask>; projects: Map<string, LocalProject> };

type TaskFields = Partial<Pick<LocalTask, "title" | "projectId" | "parentId" | "position" | "sequential" | "status" | "context" | "startDate" | "dueDate" | "notes">>;

// What a device sends to /api/sync (validated there by lib/sync.ts).
export type Change = { id: string; at: string; entity: "task" } & (
  | { op: "create"; fields: TaskFields & { title: string } }
  | { op: "update"; fields: TaskFields }
  | { op: "delete" }
);

export const emptyData = (): Data => ({ tasks: new Map(), projects: new Map() });

function withRules(task: LocalTask, before: LocalTask | undefined, at: string, data: Data): LocalTask {
  const next = { ...task };
  const parent = next.parentId ? data.tasks.get(next.parentId) : undefined;
  if (parent) next.projectId = parent.projectId;
  // A subtask is already clarified, so it never sits in the inbox.
  if (next.parentId && next.status === "inbox") next.status = "next";
  if (next.status !== "done") next.completedAt = null;
  else if (before?.status !== "done") next.completedAt = at;
  return next;
}

function apply(data: Data, change: Change) {
  const { tasks } = data;
  const before = tasks.get(change.id);
  if (change.op === "delete") {
    tasks.delete(change.id);
    for (const t of [...tasks.values()]) if (t.parentId === change.id) tasks.delete(t.id);
    return;
  }
  if (change.op === "create") {
    if (before) return;
    const blank: LocalTask = {
      id: change.id, title: "", projectId: null, parentId: null, position: Date.parse(change.at) / 1000, sequential: false, status: "inbox",
      context: null, startDate: null, dueDate: null, notes: null, completedAt: null, createdAt: change.at, updatedAt: change.at,
    };
    tasks.set(change.id, withRules({ ...blank, ...change.fields }, undefined, change.at, data));
    return;
  }
  if (!before) return;
  const after = withRules({ ...before, ...change.fields, updatedAt: change.at }, before, change.at, data);
  tasks.set(after.id, after);
  if (after.parentId) return;
  // A parent carries its subtasks along: moving it moves them, completing it completes them.
  const completed = after.status === "done" && before.status !== "done";
  for (const child of [...tasks.values()]) {
    if (child.parentId !== after.id) continue;
    const moved = { ...child, projectId: after.projectId };
    tasks.set(child.id, completed && child.status !== "done" ? { ...moved, status: "done", completedAt: change.at, updatedAt: change.at } : moved);
  }
}

// The server's data with this device's unsent changes on top. The input stays as it was.
export function withChanges(base: Data, changes: Change[]): Data {
  const data = { tasks: new Map(base.tasks), projects: new Map(base.projects) };
  for (const change of changes) apply(data, change);
  return data;
}
