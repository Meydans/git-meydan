import type { Task } from "@/db/schema";
import { focusOf } from "../focus.ts";
import { healthOf } from "../health.ts";
import { addDays, todayInIsrael } from "../labels.ts";
import type { ListKey } from "../lists.ts";
import { blockedIds, readySubtasks } from "../sequence.ts";
import type { Data, LocalTask } from "./model.ts";

// The lists, their counts and the sidebar numbers, worked out from the device's copy.
// Same rules as the SQL in lib/queries.ts, which the REST API and MCP use.

export type Filters = { context?: Task["context"] | "none"; projectId?: string; q?: string };

const compare = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
const byDueThenCreated = (a: LocalTask, b: LocalTask) =>
  (a.dueDate === b.dueDate ? 0 : a.dueDate === null ? 1 : b.dueDate === null ? -1 : compare(a.dueDate, b.dueDate)) || compare(a.createdAt, b.createdAt);
const byPosition = (a: LocalTask, b: LocalTask) => a.position - b.position;

function group(tasks: LocalTask[], key: (t: LocalTask) => string | null) {
  const groups = new Map<string, LocalTask[]>();
  for (const t of tasks) {
    const k = key(t);
    if (k === null) continue;
    const members = groups.get(k);
    if (members) members.push(t);
    else groups.set(k, [t]);
  }
  return groups;
}

// Everything derived once per version of the data.
function index(data: Data, today: string) {
  const all = [...data.tasks.values()];
  const children = group(all, (t) => t.parentId);
  const top = group(all, (t) => (t.parentId ? null : t.projectId));
  const blocked = new Set<string>();
  for (const [id, siblings] of children) for (const b of blockedIds(siblings, data.tasks.get(id)?.sequential ?? false)) blocked.add(b);
  for (const [id, siblings] of top) for (const b of blockedIds(siblings, data.projects.get(id)?.sequential ?? false)) blocked.add(b);
  // Tasks of a dropped project leave every working list.
  const kept = (t: LocalTask) => !t.projectId || data.projects.get(t.projectId)?.status !== "dropped";
  const available = (t: LocalTask) => t.startDate === null || t.startDate <= today;
  return { all, children, top, blocked, kept, available, today };
}
export type Index = ReturnType<typeof index>;

const cache = new WeakMap<Data, Index>();
export function indexOf(data: Data, today = todayInIsrael()): Index {
  const cached = cache.get(data);
  if (cached?.today === today) return cached;
  const fresh = index(data, today);
  cache.set(data, fresh);
  return fresh;
}

export const childrenOf = (ix: Index, id: string) => [...(ix.children.get(id) ?? [])].sort(byPosition);

export function listTasks(ix: Index, list: ListKey, { context, projectId, q }: Filters) {
  const needle = q?.toLowerCase();
  const matches = (t: LocalTask) =>
    (!context || (context === "none" ? t.context === null : t.context === context)) &&
    (!projectId || t.projectId === projectId) &&
    (!needle || t.title.toLowerCase().includes(needle) || !!t.notes?.toLowerCase().includes(needle));
  if (list === "done") {
    return ix.all.filter((t) => t.status === "done" && !t.parentId && matches(t)).sort((a, b) => compare(b.updatedAt, a.updatedAt)).slice(0, 100);
  }
  const open = ix.all.filter((t) => t.status !== "done" && ix.kept(t) && matches(t));
  // Date views include subtasks, so no date is ever hidden.
  if (list === "deferred") return open.filter((t) => !ix.available(t)).sort((a, b) => compare(a.startDate!, b.startDate!) || compare(a.createdAt, b.createdAt));
  if (list === "scheduled") return open.filter((t) => t.dueDate !== null).sort(byDueThenCreated);
  return open.filter((t) => t.status === list && !t.parentId && ix.available(t) && (list !== "next" || !ix.blocked.has(t.id))).sort(byDueThenCreated);
}

// A list as its screen shows it. In the status lists, which hold top-level tasks, a context
// filter also matches the ready subtasks of the listed tasks: a matching subtask gets a card of
// its own when its parent doesn't match (otherwise it's already inside the parent's card).
export function listScreen(ix: Index, list: ListKey, filters: Filters) {
  const statusList = list === "inbox" || list === "next" || list === "waiting" || list === "someday";
  const base = listTasks(ix, list, statusList ? { ...filters, context: undefined } : filters);
  const { context } = filters;
  const matches = (t: LocalTask) => !context || (context === "none" ? !t.context : t.context === context);
  const ready = (t: LocalTask) => (statusList ? readySubtasks(t, childrenOf(ix, t.id), list, ix.today) : []);
  const rows = statusList ? base.flatMap((t) => (matches(t) ? [t] : ready(t).filter(matches))) : base;
  // Chip counts match what each filter would show.
  const counted = statusList ? base.flatMap((t) => [t, ...ready(t).filter((s) => s.context !== t.context)]) : rows;
  const contextCounts: Partial<Record<NonNullable<Task["context"]>, number>> = {};
  for (const t of counted) if (t.context) contextCounts[t.context] = (contextCounts[t.context] ?? 0) + 1;
  return { rows, contextCounts, withoutContext: counted.filter((t) => !t.context).length };
}

// Whether completing these left the project with nothing to do next.
export function projectCleared(data: Data, projectId: string | null) {
  const project = projectId ? data.projects.get(projectId) : undefined;
  if (!project) return false;
  const ix = indexOf(data);
  return !focusOf(project, ix.all.filter((t) => t.projectId === project.id && t.status !== "done").sort(byPosition), ix.today).nextAction;
}

const israelDay = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Jerusalem" });

export function shellNumbers(data: Data) {
  const ix = indexOf(data);
  const counts = Object.fromEntries(
    (["inbox", "next", "waiting", "scheduled", "deferred", "someday"] as const).map((list) => [list, listTasks(ix, list, {}).length]),
  ) as Record<ListKey, number>;
  counts.done = ix.all.filter((t) => t.status === "done" && !t.parentId).length;
  const perDay = group(ix.all, (t) => (t.completedAt ? israelDay.format(new Date(t.completedAt)) : null));
  const actionable = new Set(ix.all.filter((t) => t.status === "next" && ix.available(t) && !ix.blocked.has(t.id)).map((t) => t.projectId));
  const projects = [...data.projects.values()];
  return {
    counts,
    overdue: listTasks(ix, "scheduled", {}).filter((t) => t.dueDate! < ix.today).length,
    activeProjects: projects.filter((p) => p.status === "active").length,
    reviewDue: projects.filter((p) => healthOf({ ...p, lastReviewedAt: p.lastReviewedAt ? new Date(p.lastReviewedAt) : null }, actionable.has(p.id)).needsReview).length,
    done: {
      today: perDay.get(ix.today)?.length ?? 0,
      week: Array.from({ length: 7 }, (_, i) => perDay.has(addDays(ix.today, i - 6))),
    },
  };
}
