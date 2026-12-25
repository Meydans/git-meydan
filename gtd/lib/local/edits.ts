"use client";

import { projectCleared } from "./lists";
import type { Change, LocalTask } from "./model";
import { change, getLocal } from "./store";

// What screens do to the device's copy. Each takes effect at once and syncs by itself.

const now = () => new Date().toISOString();

export function addTask(fields: Extract<Change, { op: "create" }>["fields"]) {
  const given = Object.fromEntries(Object.entries(fields).filter(([, value]) => value !== undefined)) as typeof fields;
  void change({ entity: "task", op: "create", id: crypto.randomUUID(), at: now(), fields: given });
}

export function editTask(id: string, fields: Partial<Pick<LocalTask, "status" | "context" | "notes">>) {
  void change({ entity: "task", op: "update", id, at: now(), fields });
}

// Says whether that emptied its project's next actions, so the toast can celebrate it.
export function completeLocally(id: string) {
  const task = getLocal().data.tasks.get(id);
  editTask(id, { status: "done" });
  // Only finishing a next action can clear a project's next actions.
  return task?.status === "next" && projectCleared(getLocal().data, task.projectId);
}
