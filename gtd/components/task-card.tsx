"use client";

import { LocalLink } from "@/components/local-link";
import { CalendarClock, CalendarDays, Check, CornerDownLeft, ListTree, Lock } from "lucide-react";
import { DoneButton } from "@/components/done-button";
import { contextIcons } from "@/components/icons";
import { taskContext } from "@/db/schema";
import { contextLabels, dueTone, projectHue, relativeDue, relativeStart, taskStatusLabels } from "@/lib/labels";
import { editTask } from "@/lib/local/edits";
import type { LocalProject, LocalTask } from "@/lib/local/model";
import { parseNotes, toggleLine } from "@/lib/notes";
import { LinkedText } from "@/components/linked-text";
import { blockedIds, readySubtasks } from "@/lib/sequence";

type Props = {
  task: LocalTask;
  project?: LocalProject;
  today: string;
  from: string;
  hideProject?: boolean;
  subtasks?: LocalTask[]; // children of this task, in manual order
  blocked?: boolean; // held back by a sequential project or parent
  parentTitle?: string; // for subtasks shown on their own (date views)
  showStatus?: boolean; // project page: one list across statuses
  pickContext?: boolean; // Next list: one-tap context for a task that has none
};

const MAX_NOTE_LINES = 6;

// A task's notes: text lines, and "- [ ] item" lines as checkboxes that can be ticked in place.
function Notes({ task, href }: { task: LocalTask; href: string }) {
  const lines = task.notes ? parseNotes(task.notes).filter((l) => l.kind === "check" || l.text.trim()) : [];
  if (lines.length === 0) return null;
  const shown = lines.slice(0, MAX_NOTE_LINES);
  return (
    <div className="notes">
      {shown.map((line, i) =>
        line.kind === "check" ? (
          <div key={i} className="check-line">
            <button
              type="button"
              className={`mini-check${line.checked ? " is-checked" : ""}`}
              aria-label={line.checked ? "ביטול סימון" : "סימון"}
              onClick={() => editTask(task.id, { notes: toggleLine(task.notes!, line.index) })}
            >
              <Check size={11} strokeWidth={3} />
            </button>
            <span className={line.checked ? "struck" : undefined}><LinkedText text={line.text} /></span>
          </div>
        ) : (
          <p key={i}><LinkedText text={line.text} /></p>
        ),
      )}
      {lines.length > shown.length && <LocalLink href={href} className="more">עוד…</LocalLink>}
    </div>
  );
}

function ContextChip({ task }: { task: LocalTask }) {
  if (!task.context) return null;
  const Icon = contextIcons[task.context];
  return (
    <span className={`chip ctx ctx-${task.context.slice(1)}`}>
      <Icon size={13} />
      {contextLabels[task.context]}
    </span>
  );
}

// Next actions are found by context, so a task without one gets a one-tap picker.
function ContextPicker({ id }: { id: string }) {
  return (
    <div className="ctx-picker">
      <span className="ctx-picker-label">איפה עושים את זה?</span>
      {taskContext.enumValues.map((c) => {
        const Icon = contextIcons[c];
        return (
          <button key={c} type="button" className={`chip ctx ctx-${c.slice(1)}`} aria-label={`הקשר: ${contextLabels[c]}`} onClick={() => editTask(id, { context: c })}>
            <Icon size={13} />
            {contextLabels[c]}
          </button>
        );
      })}
    </div>
  );
}

export function TaskCard({ task, project, today, from, hideProject, subtasks = [], blocked, parentTitle, showStatus, pickContext }: Props) {
  const done = task.status === "done";
  const lines = task.notes ? parseNotes(task.notes).filter((l) => l.kind === "check" || l.text.trim()) : [];
  const checks = lines.filter((l) => l.kind === "check");
  const checked = checks.filter((l) => l.kind === "check" && l.checked).length;
  const ContextIcon = task.context ? contextIcons[task.context] : null;
  const href = `/tasks/${task.id}?from=${encodeURIComponent(from)}`;
  const deferred = !done && task.startDate !== null && task.startDate > today;
  const subDone = subtasks.filter((s) => s.status === "done").length;
  const openSubtasks = subtasks.length - subDone;
  const subBlocked = blockedIds(subtasks, task.sequential);
  // The subtasks to do now: in Next, not deferred, not waiting their turn in a sequence.
  const ready = readySubtasks(task, subtasks, "next", today);
  const isParent = subtasks.length > 0;

  return (
    <li className={`card${done ? " card-done" : ""}${deferred ? " card-deferred" : ""}${blocked ? " card-blocked" : ""}`}>
      <DoneButton id={task.id} done={done} openSubtasks={openSubtasks} />

      <div className="card-body">
        {parentTitle && task.parentId && (
          <LocalLink href={`/tasks/${task.parentId}?from=${encodeURIComponent(from)}`} className="parent-link">
            <CornerDownLeft size={12} /> {parentTitle}
          </LocalLink>
        )}
        <LocalLink href={href} className="card-title">
          {blocked && <Lock size={14} className="lock" aria-label="חסום" />}
          {task.title}
        </LocalLink>

        {project && !hideProject && (
          <LocalLink href={`/projects/${project.id}`} className="project-link" style={{ "--hue": projectHue(project.id) } as React.CSSProperties}>
            {project.name}
          </LocalLink>
        )}

        {lines.length > 0 &&
          (isParent ? (
            // A parent only groups the work: its description stays folded, the next steps show.
            <details className="notes-toggle">
              <summary>תיאור</summary>
              <Notes task={task} href={href} />
            </details>
          ) : (
            <Notes task={task} href={href} />
          ))}

        {(ContextIcon || task.dueDate || deferred || checks.length > 0 || showStatus || blocked) && (
          <div className="chips">
            {showStatus && !done && <span className={`chip status status-${task.status}`}>{taskStatusLabels[task.status]}</span>}
            {blocked && (
              <span className="chip blocked">
                <Lock size={12} /> אחרי הקודמת
              </span>
            )}
            {ContextIcon && task.context && (
              <span className={`chip ctx ctx-${task.context.slice(1)}`}>
                <ContextIcon size={13} />
                {contextLabels[task.context]}
              </span>
            )}
            {deferred && (
              <span className="chip deferred">
                <CalendarClock size={13} />
                {relativeStart(task.startDate!, today)}
              </span>
            )}
            {task.dueDate && (
              <span className={`chip due due-${done ? "later" : dueTone(task.dueDate, today)}`}>
                <CalendarDays size={13} />
                {relativeDue(task.dueDate, today)}
              </span>
            )}
            {checks.length > 0 && (
              <span className="chip">
                <Check size={13} />
                {checked}/{checks.length}
              </span>
            )}
          </div>
        )}

        {pickContext && !done && <ContextPicker id={task.id} />}

        {ready.length > 0 && (
          <ul className="ready-subtasks" aria-label="הבאות לביצוע">
            {ready.map((sub) => {
              const subHref = `/tasks/${sub.id}?from=${encodeURIComponent(from)}`;
              return (
                <li key={sub.id} className="ready-subtask">
                  <DoneButton id={sub.id} done={false} />
                  <div className="ready-body">
                    <div className="ready-head">
                      <LocalLink href={subHref} className="ready-title">{sub.title}</LocalLink>
                      <ContextChip task={sub} />
                      {sub.dueDate && <span className={`chip due due-${dueTone(sub.dueDate, today)}`}>{relativeDue(sub.dueDate, today)}</span>}
                    </div>
                    <Notes task={sub} href={subHref} />
                  </div>
                </li>
              );
            })}
          </ul>
        )}

        {subtasks.length > 0 && (
          <details className="subtasks">
            <summary>
              <ListTree size={14} />
              <span>{ready.length > 0 ? "כל תתי־המשימות" : "תתי־משימות"} {subDone}/{subtasks.length}{task.sequential ? " · ברצף" : ""}</span>
              <span className="subtask-progress" aria-hidden>
                <span style={{ width: `${Math.round((subDone / subtasks.length) * 100)}%` }} />
              </span>
            </summary>
            <ul>
              {subtasks.map((sub) => (
                <li key={sub.id} className={`subtask${sub.status === "done" ? " is-done" : ""}${subBlocked.has(sub.id) ? " is-blocked" : ""}`}>
                  <DoneButton id={sub.id} done={sub.status === "done"} small />
                  <LocalLink href={`/tasks/${sub.id}?from=${encodeURIComponent(from)}`}>
                    {subBlocked.has(sub.id) && <Lock size={12} className="lock" aria-label="חסום" />}
                    {sub.title}
                  </LocalLink>
                  {sub.dueDate && sub.status !== "done" && (
                    <span className={`chip due due-${dueTone(sub.dueDate, today)}`}>{relativeDue(sub.dueDate, today)}</span>
                  )}
                </li>
              ))}
            </ul>
          </details>
        )}
      </div>
    </li>
  );
}
