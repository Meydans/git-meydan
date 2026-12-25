import type { Project, Task } from "@/db/schema";
import { blockedIds } from "./sequence.ts";

// A project's next action. Pure, so the server and the device share it.

export type Focus<T> = {
  nextAction: T | null; // the one action to do next, in project order
  // What to show as "next": that action, or when it's a parent with subtasks, the subtasks
  // that can be done now (the first one in a sequential parent, all of them in a parallel one).
  actions: T[];
  parent: T | null; // when the actions are subtasks, their parent
  parallelNext: number; // next actions that can be done right now, side by side
};

type Row = Pick<Task, "id" | "parentId" | "status" | "position" | "startDate" | "sequential">;

// Walks the project's open tasks in manual order, using the same rules as the Next list
// (available, not blocked in a sequence); a parent with open subtasks stands for its
// actionable subtasks.
export function focusOf<T extends Row>(project: Pick<Project, "sequential">, open: T[], today: string): Focus<T> {
  const actionable = (t: T, blocked: Set<string>) => t.status === "next" && (!t.startDate || t.startDate <= today) && !blocked.has(t.id);
  const top = open.filter((t) => !t.parentId);
  const blockedTop = blockedIds(top, project.sequential);
  const focus: Focus<T> = { nextAction: null, actions: [], parent: null, parallelNext: 0 };
  for (const task of top) {
    if (!actionable(task, blockedTop)) continue;
    const children = open.filter((c) => c.parentId === task.id);
    const blockedChildren = blockedIds(children, task.sequential);
    const ready = children.filter((c) => actionable(c, blockedChildren));
    focus.parallelNext += ready.length || 1;
    if (!focus.nextAction) {
      // Blocked subtasks aren't "ready", so a sequential parent yields only its first step.
      focus.actions = ready.length ? ready : [task];
      focus.nextAction = focus.actions[0];
      focus.parent = ready.length ? task : null;
    }
  }
  return focus;
}
