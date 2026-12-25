import { and, asc, inArray, ne } from "drizzle-orm";
import { db } from "@/db";
import { tasks, type Project, type Task } from "@/db/schema";
import { focusOf, type Focus } from "./focus";
import { todayInIsrael } from "./labels";

export type ProjectFocus = Focus<Task>;

// What each project's card shows as next (rules in lib/focus.ts).
export async function projectFocus(list: Pick<Project, "id" | "sequential">[], today = todayInIsrael()) {
  const ids = list.map((p) => p.id);
  const rows = ids.length
    ? await db.select().from(tasks).where(and(inArray(tasks.projectId, ids), ne(tasks.status, "done"))).orderBy(asc(tasks.position))
    : [];
  return new Map<string, ProjectFocus>(list.map((p) => [p.id, focusOf(p, rows.filter((t) => t.projectId === p.id), today)]));
}
