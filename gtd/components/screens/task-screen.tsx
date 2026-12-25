"use client";

import { useSearchParams } from "next/navigation";
import { useState } from "react";
import { LocalLink } from "@/components/local-link";
import { ArrowRight, CornerDownLeft, ListTree, Lock, Plus, Trash2 } from "lucide-react";
import { DoneButton } from "@/components/done-button";
import { MoveButtons } from "@/components/move-buttons";
import { CopyLink } from "@/components/copy-link";
import { TaskDates } from "@/components/task-dates";
import { contextIcons, listIcons } from "@/components/icons";
import { taskContext, taskStatus } from "@/db/schema";
import { contextLabels, taskStatusLabels } from "@/lib/labels";
import { blockedIds } from "@/lib/sequence";
import { safePath } from "@/lib/safe-path";
import { TextLink } from "@/components/linked-text";
import { linksIn } from "@/lib/text-links";
import { NotFound } from "@/components/not-found";
import { SequenceToggle } from "@/components/sequence-toggle";
import { addTask, changedFields, deleteTask, editTask, saveTask } from "@/lib/local/edits";
import { blockingTask, childrenOf, indexOf } from "@/lib/local/lists";
import type { Data, LocalTask, Rule } from "@/lib/local/model";
import { go } from "@/lib/local/routes";

const ruleMessages: Record<Rule, string> = {
  dates: "תאריך ההתחלה חייב להיות לפני תאריך היעד או באותו יום.",
  nested: "אפשר לקנן רק רמה אחת: משימת האב שנבחרה היא בעצמה תת־משימה.",
  "has-subtasks": "למשימה הזו יש תתי־משימות, ולכן היא לא יכולה להיות תת־משימה.",
  "no-parent": "משימת האב שנבחרה כבר לא קיימת.",
  self: "משימה לא יכולה להיות משימת האב של עצמה.",
};

export function TaskScreen({ id, data }: { id: string; data: Data }) {
  const task = data.tasks.get(id);
  if (!task) return <NotFound text="המשימה לא נמצאה. ייתכן שנמחקה." href="/inbox" label="לתיבת האיסוף" />;
  return <TaskDetail task={task} data={data} />;
}

function TaskDetail({ task, data }: { task: LocalTask; data: Data }) {
  const { id } = task;
  const params = useSearchParams();
  const [rule, setRule] = useState<Rule | null>(null);
  // The task as it was when the form opened: saving sends only what was changed from it.
  const [opened] = useState(task);
  const ix = indexOf(data);
  const back = safePath(params.get("from"), `/${opened.status}`);
  const subtasks = childrenOf(ix, id);
  const selectable = [...data.projects.values()]
    .filter((p) => (p.status !== "done" && p.status !== "dropped") || p.id === task.projectId)
    .sort((a, b) => a.name.localeCompare(b.name, "he"));
  const parent = task.parentId ? data.tasks.get(task.parentId) : undefined;

  // Tasks this one could be nested under: open top-level tasks in the same project (or also
  // without one). A task that has subtasks can't become a subtask (one level only).
  const parentCandidates =
    subtasks.length > 0
      ? []
      : ix.all
          .filter((t) => t.id === task.parentId || (!t.parentId && t.status !== "done" && t.id !== id && t.projectId === task.projectId))
          .sort((a, b) => a.position - b.position)
          .slice(-100);

  // Is this task waiting on an earlier one in a sequential parent or project?
  const blockedBy = blockingTask(data, task);

  function save(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    const text = (name: string) => String(form.get(name) ?? "").trim() || null;
    const title = text("title");
    if (!title) return;
    const edited = {
      title,
      notes: text("notes"),
      status: form.get("status") as LocalTask["status"],
      context: text("context") as LocalTask["context"],
      startDate: text("startDate"),
      dueDate: text("dueDate"),
      // Fields the form doesn't offer (a subtask's project, a parent's parent) stay as they are.
      ...(form.has("projectId") && { projectId: text("projectId") }),
      ...(form.has("parentId") && { parentId: text("parentId") }),
    };
    const broken = saveTask(id, changedFields(opened, edited));
    setRule(broken);
    if (!broken) go(back);
  }

  const subBlocked = blockedIds(subtasks, task.sequential);
  const openSubtasks = subtasks.filter((s) => s.status !== "done").length;

  return (
    <div className="detail">
      <div className="detail-top">
        <LocalLink href={back} className="back">
          <ArrowRight size={18} /> חזרה
        </LocalLink>
        <CopyLink path={`/tasks/${task.id}`} title={task.title} />
      </div>

      {parent && (
        <LocalLink href={`/tasks/${parent.id}?from=${encodeURIComponent(back)}`} className="parent-link big">
          <CornerDownLeft size={14} /> חלק מ: {parent.title}
        </LocalLink>
      )}
      {blockedBy && (
        <p className="blocked-box">
          <Lock size={15} /> ממתינה בתור: קודם צריך לסיים את &quot;{blockedBy.title}&quot;.
        </p>
      )}

      <form onSubmit={save} className="detail-form">
        <input name="title" defaultValue={opened.title} required className="title-input" aria-label="כותרת" />
        <textarea
          name="notes"
          defaultValue={opened.notes ?? ""}
          rows={5}
          className="notes-input"
          placeholder={"הערות. שורה שמתחילה ב־\"- [ ] \" הופכת לצ'קליסט."}
          aria-label="הערות"
        />
        {/* Links in the notes, clickable (the editor itself is plain text). */}
        {linksIn(task.notes).length > 0 && (
          <div className="notes-links">
            <span className="field-caption">קישורים</span>
            {linksIn(task.notes).map((l) => (
              <TextLink key={l.url} {...l} />
            ))}
          </div>
        )}

        <fieldset className="segmented">
          <legend>רשימה</legend>
          {/* A subtask is already clarified, so it never goes back to the inbox. */}
          {taskStatus.enumValues.filter((s) => !(task.parentId && s === "inbox")).map((s) => {
            const Icon = listIcons[s];
            return (
              <label key={s} className={`seg seg-${s}`}>
                <input type="radio" name="status" value={s} defaultChecked={opened.status === s} />
                <Icon size={20} />
                <span>{taskStatusLabels[s]}</span>
              </label>
            );
          })}
        </fieldset>

        <div className="field">
          <span className="field-label">הקשר</span>
          <div className="radio-chips">
            <label className="chip-radio">
              <input type="radio" name="context" value="" defaultChecked={!opened.context} />
              <span>ללא</span>
            </label>
            {taskContext.enumValues.map((c) => {
              const Icon = contextIcons[c];
              return (
                <label key={c} className={`chip-radio ctx-${c.slice(1)}`}>
                  <input type="radio" name="context" value={c} defaultChecked={opened.context === c} />
                  <span><Icon size={14} /> {contextLabels[c]}</span>
                </label>
              );
            })}
          </div>
        </div>

        <label className="field">
          <span className="field-label">פרויקט</span>
          {/* A subtask always lives in its parent's project (enforced in the DB). */}
          <select name="projectId" defaultValue={opened.projectId ?? ""} disabled={!!parent}>
            <option value="">ללא פרויקט</option>
            {selectable.map((p) => (
              <option key={p.id} value={p.id}>{p.name}</option>
            ))}
          </select>
          {parent && <span className="field-hint">תת־משימה נמצאת תמיד בפרויקט של משימת האב.</span>}
        </label>

        {subtasks.length === 0 && (
          <label className="field">
            <span className="field-label">משימת אב</span>
            <select name="parentId" defaultValue={opened.parentId ?? ""}>
              <option value="">ללא (משימה עצמאית)</option>
              {parentCandidates.map((c) => (
                <option key={c.id} value={c.id}>{c.title}</option>
              ))}
            </select>
          </label>
        )}

        {rule && <p className="form-error">{ruleMessages[rule]}</p>}
        <TaskDates startDate={opened.startDate} dueDate={opened.dueDate} today={ix.today} />

        <div className="detail-actions">
          <button className="primary">שמירה</button>
          <LocalLink href={back} className="button">ביטול</LocalLink>
        </div>
      </form>

      {!parent && (
        <section className="subtask-panel">
          <div className="subtask-panel-head">
            <h2><ListTree size={16} /> תתי־משימות {subtasks.length > 0 && <span className="head-count">{subtasks.length - openSubtasks}/{subtasks.length}</span>}</h2>
            {subtasks.length > 1 && (
              <SequenceToggle sequential={task.sequential} onChange={(sequential) => editTask(id, { sequential })} />
            )}
          </div>
          {subtasks.length > 0 && (
            <ul className="subtask-list">
              {subtasks.map((sub) => (
                <li key={sub.id} className={`subtask${sub.status === "done" ? " is-done" : ""}${subBlocked.has(sub.id) ? " is-blocked" : ""}`}>
                  <DoneButton id={sub.id} done={sub.status === "done"} small />
                  <LocalLink href={`/tasks/${sub.id}?from=${encodeURIComponent(`/tasks/${task.id}`)}`}>
                    {subBlocked.has(sub.id) && <Lock size={12} className="lock" aria-label="חסום" />}
                    {sub.title}
                  </LocalLink>
                  {sub.status !== "done" && <MoveButtons id={sub.id} />}
                </li>
              ))}
            </ul>
          )}
          <form
            className="capture subtask-add"
            onSubmit={(e) => {
              e.preventDefault();
              const title = String(new FormData(e.currentTarget).get("title")).trim();
              if (title) addTask({ title, parentId: id, status: "next" });
              e.currentTarget.reset();
            }}
          >
            <Plus size={18} className="capture-icon" aria-hidden />
            <input name="title" placeholder="הוספת תת־משימה" required autoComplete="off" />
            <button className="primary">הוספה</button>
          </form>
        </section>
      )}

      <div className="danger-zone">
        <button
          type="button"
          className="danger"
          onClick={() => {
            if (!confirm("למחוק את המשימה?")) return;
            go(back);
            deleteTask(id);
          }}
        >
          <Trash2 size={16} /> מחיקת משימה{subtasks.length > 0 ? ` (כולל ${subtasks.length} תתי־משימות)` : ""}
        </button>
      </div>
    </div>
  );
}
