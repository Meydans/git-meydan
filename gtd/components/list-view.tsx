"use client";

import { usePathname, useSearchParams } from "next/navigation";
import { Capture } from "@/components/capture";
import { FilterBar } from "@/components/filter-bar";
import { listIcons } from "@/components/icons";
import { TaskCard } from "@/components/task-card";
import { taskContext } from "@/db/schema";
import { daysBetween } from "@/lib/labels";
import { captureStatus, isList, listHints, listLabels } from "@/lib/lists";
import { childrenOf, indexOf, listScreen, type Filters } from "@/lib/local/lists";
import type { LocalTask } from "@/lib/local/model";
import { useLocal } from "@/lib/local/store";

// Scheduled groups by due date; Deferred groups by start date (always in the future there).
const buckets = [
  { key: "overdue", label: "באיחור", test: (d: number) => d < 0 },
  { key: "today", label: "היום", test: (d: number) => d === 0 },
  { key: "tomorrow", label: "מחר", test: (d: number) => d === 1 },
  { key: "week", label: "השבוע", test: (d: number) => d > 1 && d < 7 },
  { key: "later", label: "בהמשך", test: (d: number) => d >= 7 },
];

// Any of the lists, drawn from the device's copy. It follows the URL itself (list and filters),
// so moving between lists and filtering never wait for the server.
export function ListView() {
  const list = usePathname().slice(1);
  const params = useSearchParams();
  const { data, ready, sync } = useLocal();
  if (!isList(list)) return null;

  const context = params.get("context");
  const filters: Filters = {
    context: context === "none" ? "none" : taskContext.enumValues.find((c) => c === context),
    projectId: params.get("project") || undefined,
    q: params.get("q")?.trim() || undefined,
  };
  const Icon = listIcons[list];
  const ix = indexOf(data);
  const { rows, contextCounts, withoutContext } = listScreen(ix, list, filters);
  const from = `/${list}${params.size ? `?${params}` : ""}`;
  // Next actions are filtered by context, so Next nudges toward giving each one a context.
  const nudgeContext = list === "next";
  const projects = [...data.projects.values()].filter((p) => p.status !== "done").sort((a, b) => a.name.localeCompare(b.name, "he"));

  const card = (task: LocalTask) => (
    <TaskCard
      key={task.id}
      task={task}
      project={task.projectId ? data.projects.get(task.projectId) : undefined}
      today={ix.today}
      from={from}
      subtasks={childrenOf(ix, task.id)}
      parentTitle={task.parentId ? data.tasks.get(task.parentId)?.title : undefined}
      pickContext={nudgeContext && !task.context}
    />
  );

  return (
    <>
      <header className={`page-head head-${list}`}>
        <Icon size={26} className="page-icon" />
        <div>
          <h1>
            {listLabels[list]} {ready && <span className="head-count">{rows.length}</span>}
          </h1>
          <p className="hint">{listHints[list]}</p>
        </div>
      </header>

      {!ready ? (
        // Only on a device's first visit: the copy hasn't arrived yet.
        <div className="empty-state" role="status">
          <p>{sync === "offline" || sync === "error" ? "צריך חיבור פעם אחת כדי להוריד את המשימות למכשיר." : "טוען…"}</p>
        </div>
      ) : (
        <>
          {list !== "done" && list !== "deferred" && (
            <Capture
              key={list}
              autoFocus={params.get("capture") === "1"}
              status={captureStatus(list)}
              placeholder={list === "inbox" || list === "scheduled" ? "מה על הראש?" : `הוספה ל${listLabels[list]}`}
            />
          )}

          <FilterBar key={`filters-${list}`} projects={projects} contextCounts={contextCounts} withoutContext={nudgeContext ? withoutContext : undefined} />

          {rows.length === 0 ? (
            <div className="empty-state">
              <Icon size={40} strokeWidth={1.5} />
              <p>{filters.context || filters.projectId || filters.q ? "אין תוצאות לסינון הזה" : "הרשימה ריקה"}</p>
            </div>
          ) : list === "scheduled" || list === "deferred" ? (
            buckets.map((b) => {
              const group = rows.filter((t) => b.test(daysBetween(ix.today, (list === "deferred" ? t.startDate : t.dueDate)!)));
              return (
                group.length > 0 && (
                  <section key={b.key} className={`bucket bucket-${b.key}`}>
                    <h2>
                      {b.label} <span className="head-count">{group.length}</span>
                    </h2>
                    <ul className="cards">{group.map(card)}</ul>
                  </section>
                )
              );
            })
          ) : (
            <ul className="cards">{rows.map(card)}</ul>
          )}
        </>
      )}
    </>
  );
}
