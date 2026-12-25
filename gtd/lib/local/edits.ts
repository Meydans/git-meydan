"use client";

import { addDays, todayInIsrael } from "../labels";
import { childrenOf, indexOf, projectCleared, projectStates, tasksOf } from "./lists";
import { brokenRule, type LocalTask, type ProjectChange, type Rule, type TaskChange } from "./model";
import { change, getLocal } from "./store";

// What screens do to the device's copy. Each takes effect at once and syncs by itself.

type NewTask = Extract<TaskChange, { op: "create" }>["fields"];
type TaskFields = Extract<TaskChange, { op: "update" }>["fields"];
type NewProject = Extract<ProjectChange, { op: "create" }>["fields"];
type ProjectFields = Extract<ProjectChange, { op: "update" }>["fields"];

const now = () => new Date().toISOString();
const given = <T extends object>(fields: T) => Object.fromEntries(Object.entries(fields).filter(([, value]) => value !== undefined)) as T;

// Only what a form really changed: conflicts are settled per field, so sending the rest would
// undo edits made elsewhere meanwhile.
export function changedFields<T extends object>(before: Record<keyof T, unknown>, edited: T): Partial<T> {
  const plain = (value: unknown) => (typeof value === "string" ? value.replace(/\r\n/g, "\n") : value);
  return Object.fromEntries(Object.entries(edited).filter(([key, value]) => plain(before[key as keyof T]) !== plain(value))) as Partial<T>;
}

export function addTask(fields: NewTask) {
  void change({ entity: "task", op: "create", id: crypto.randomUUID(), at: now(), fields: given(fields) });
}

export function editTask(id: string, fields: TaskFields) {
  void change({ entity: "task", op: "update", id, at: now(), fields });
}

// Saves the task form. Returns the rule it would break instead, for a message next to the form.
export function saveTask(id: string, fields: TaskFields): Rule | null {
  const { data } = getLocal();
  const task = data.tasks.get(id);
  if (!task || Object.keys(fields).length === 0) return null;
  const rule = brokenRule(data, { ...task, ...fields });
  if (!rule) editTask(id, fields);
  return rule;
}

export function deleteTask(id: string) {
  void change({ entity: "task", op: "delete", id, at: now() });
}

// Says whether that emptied its project's next actions, so the toast can celebrate it.
export function completeTask(id: string) {
  const task = getLocal().data.tasks.get(id);
  editTask(id, { status: "done" });
  // Only finishing a next action can clear a project's next actions.
  return task?.status === "next" && projectCleared(getLocal().data, task.projectId);
}

// Moves a task one step among its open siblings: the same parent's subtasks, or the same
// project's top-level tasks. Swapping positions keeps everyone else in place.
export function moveTask(id: string, direction: "up" | "down") {
  const { data } = getLocal();
  const task = data.tasks.get(id);
  if (!task) return;
  const ix = indexOf(data);
  const siblings = task.parentId ? childrenOf(ix, task.parentId) : task.projectId ? tasksOf(ix, task.projectId).filter((t) => !t.parentId) : [];
  const open = siblings.filter((t) => t.status !== "done");
  const neighbour: LocalTask | undefined = direction === "up" ? open.findLast((t) => t.position < task.position) : open.find((t) => t.position > task.position);
  if (!neighbour) return;
  const at = now();
  void change(
    { entity: "task", op: "update", id, at, fields: { position: neighbour.position } },
    { entity: "task", op: "update", id: neighbour.id, at, fields: { position: task.position } },
  );
}

// Follow-up for a waiting item: its start date, so it leaves Waiting until the day to check
// again. Never later than the due date.
export function setFollowUp(id: string, date: string) {
  const tomorrow = addDays(todayInIsrael(), 1);
  const startDate = date > tomorrow ? date : tomorrow;
  const due = getLocal().data.tasks.get(id)?.dueDate;
  editTask(id, { startDate: due && startDate > due ? due : startDate });
}

export function addProject(fields: NewProject) {
  const id = crypto.randomUUID();
  void change({ entity: "project", op: "create", id, at: now(), fields });
  return id;
}

export function editProject(id: string, fields: ProjectFields) {
  if (Object.keys(fields).length > 0) void change({ entity: "project", op: "update", id, at: now(), fields });
}

export function deleteProject(id: string) {
  void change({ entity: "project", op: "delete", id, at: now() });
}

// The next review comes due after the project's cadence; a stall present at this moment counts
// as acknowledged until then.
export function markReviewed(id: string) {
  const project = projectStates(getLocal().data).find((p) => p.id === id);
  if (project) editProject(id, { lastReviewedAt: now(), stallAcknowledged: project.isStalled });
}

// An acknowledged stall ends once the project has a next action again, so a later stall counts
// as new and enters the review queue right away.
export function endRecoveredStalls() {
  for (const p of projectStates(getLocal().data)) if (p.status === "active" && p.stallAcknowledged && !p.isStalled) editProject(p.id, { stallAcknowledged: false });
}
