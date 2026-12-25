import type { Task } from "@/db/schema";
import { addDays, contextLabels, todayInIsrael } from "../labels.ts";
import { childrenOf, indexOf, listTasks } from "./lists.ts";
import type { Data, LocalTask } from "./model.ts";
import { readySubtasks } from "../sequence.ts";

// What the Android app shows outside its screens: the Next widget and the morning reminder.
// Worked out for a week ahead, because tasks come back on their start date also when the phone
// has no network. The app makes it from its own copy, and /api/device from the database.

const DAYS = 7;
const WIDGET_ITEMS = 25;
const REMINDER_LINES = 6;

type Day = {
  date: string;
  next: { id: string; title: string; context: string | null }[];
  // Null when there's nothing to say that morning.
  reminder: { title: string; lines: string[]; path: string } | null;
};
export type Snapshot = { days: Day[] };

const label = (context: Task["context"]) => (context ? contextLabels[context] : null);
const titled = (caption: string, tasks: LocalTask[]) => tasks.map((t) => `${caption}: ${t.title}`);

function dayOf(data: Data, date: string): Day {
  const ix = indexOf(data, date);
  // A parent stands for the subtasks that can be done now, as on its card.
  const actions = listTasks(ix, "next", {}).flatMap((t) => {
    const ready = readySubtasks(t, childrenOf(ix, t.id), "next", date);
    return ready.length > 0 ? ready : [t];
  });
  const scheduled = listTasks(ix, "scheduled", {});
  const today = scheduled.filter((t) => t.dueDate === date);
  const late = scheduled.filter((t) => t.dueDate! < date);
  const due = new Set([...today, ...late]);
  const starting = ix.all.filter((t) => t.startDate === date && t.status !== "done" && ix.kept(t) && !due.has(t));
  const lines = [...titled("היום", today), ...titled("באיחור", late), ...titled("חוזר היום", starting)];
  const more = lines.length - REMINDER_LINES;
  return {
    date,
    next: actions.slice(0, WIDGET_ITEMS).map((t) => ({ id: t.id, title: t.title, context: label(t.context) })),
    reminder:
      lines.length === 0
        ? null
        : {
            title: lines.length === 1 ? "משימה אחת להיום" : `${lines.length} משימות להיום`,
            lines: more > 0 ? [...lines.slice(0, REMINDER_LINES), `ועוד ${more}`] : lines,
            path: due.size > 0 ? "/scheduled" : "/next",
          },
  };
}

export function snapshotOf(data: Data, today = todayInIsrael()): Snapshot {
  return { days: Array.from({ length: DAYS }, (_, i) => dayOf(data, addDays(today, i))) };
}
