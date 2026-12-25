import { db } from "@/db";
import { projects, tasks } from "@/db/schema";
import { handler } from "@/lib/api";
import type { LocalProject, LocalTask } from "@/lib/local/model";
import { snapshotOf } from "@/lib/local/snapshot";

// The Android app's widget and reminder, for refreshing them while the app is closed.
export const GET = handler(async () => {
  const rows = await Promise.all([db.select().from(tasks), db.select().from(projects)]);
  const [allTasks, allProjects] = JSON.parse(JSON.stringify(rows)) as [LocalTask[], LocalProject[]];
  return Response.json(snapshotOf({ tasks: new Map(allTasks.map((t) => [t.id, t])), projects: new Map(allProjects.map((p) => [p.id, p])) }));
});
