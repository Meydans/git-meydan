"use client";

import { useSearchParams } from "next/navigation";
import { LocalLink } from "@/components/local-link";
import { ArrowLeft, Check, CheckCircle2, X } from "lucide-react";
import { Capture } from "@/components/capture";
import { OutcomeCheck } from "@/components/review-client";
import { ReviewMeta } from "@/components/review-meta";
import { TriageItem } from "@/components/triage";
import { projectStatus } from "@/db/schema";
import { projectHue, projectStatusLabels, relativeDue } from "@/lib/labels";
import { queueOf } from "@/lib/health";
import { editProject, markReviewed } from "@/lib/local/edits";
import { calendarAhead, focusOfProject, indexOf, listTasks, projectStates, tasksOf, type ProjectState } from "@/lib/local/lists";
import type { Data, LocalTask } from "@/lib/local/model";
import { go } from "@/lib/local/routes";
import { blockedIds } from "@/lib/sequence";
import { clearable, REVIEW_STEPS, stepLabels, type ReviewStep } from "@/lib/weekly-review";

const href = (step: ReviewStep, project?: string) => `/review?step=${step}${project ? `&project=${project}` : ""}`;

function stepCounts(data: Data): Record<ReviewStep, number> {
  const ix = indexOf(data);
  const count = (list: "inbox" | "waiting" | "someday") => listTasks(ix, list, {}).length;
  return { inbox: count("inbox"), waiting: count("waiting"), projects: queueOf(projectStates(data)).length, someday: count("someday"), calendar: calendarAhead(ix).length };
}

export function ReviewScreen({ data }: { data: Data }) {
  const params = useSearchParams();
  const counts = stepCounts(data);
  // Without a step, start at the first one that has something waiting.
  const step: ReviewStep =
    REVIEW_STEPS.find((s) => s === params.get("step")) ?? REVIEW_STEPS.find((s) => clearable(s) && counts[s] > 0) ?? "projects";
  const index = REVIEW_STEPS.indexOf(step);
  const nextStep = REVIEW_STEPS[index + 1];

  return (
    <div className="review-flow">
      <header className="review-top">
        <div className="review-brand">
          <span className="brand">GTD</span> <strong>סקירה שבועית</strong>
        </div>
        <nav className="stepper" aria-label="שלבי הסקירה">
          {REVIEW_STEPS.map((s, i) => {
            const clear = clearable(s) && counts[s] === 0;
            return (
              <LocalLink key={s} href={href(s)} className={`step${s === step ? " current" : ""}${clear ? " clear" : ""}`} aria-current={s === step ? "step" : undefined}>
                {clear ? <Check size={14} /> : <span>{i + 1} ·</span>} {stepLabels[s]}
                {!clear && counts[s] > 0 && <span className="step-count">{counts[s]}</span>}
              </LocalLink>
            );
          })}
        </nav>
        <div className="step-mobile">
          <span>
            שלב {index + 1} מתוך {REVIEW_STEPS.length} · <strong>{stepLabels[step]}</strong>
          </span>
          <div className="step-bar" aria-hidden>
            {REVIEW_STEPS.map((s, i) => (
              <span key={s} className={i < index || (clearable(s) && counts[s] === 0) ? "done" : i === index ? "current" : undefined} />
            ))}
          </div>
        </div>
        <LocalLink href="/projects" className="review-exit" aria-label="יציאה ושמירה">
          <span>יציאה ושמירה</span>
          <X size={20} />
        </LocalLink>
      </header>

      {step === "projects" ? (
        <ProjectsStep projectId={params.get("project")} data={data} nextStep={nextStep} />
      ) : (
        <ListStep step={step} data={data} nextStep={nextStep} />
      )}
    </div>
  );
}

function StepFooter({ nextStep, children }: { nextStep?: ReviewStep; children?: React.ReactNode }) {
  return (
    <footer className="review-footer">
      {children ?? (
        <LocalLink href={nextStep ? href(nextStep) : "/projects"} className="button primary">
          {nextStep ? <>המשך: {stepLabels[nextStep]} <ArrowLeft size={16} /></> : <>סיום הסקירה <Check size={16} /></>}
        </LocalLink>
      )}
    </footer>
  );
}

const stepHints: Record<Exclude<ReviewStep, "projects">, string> = {
  inbox: "כל פריט: פעולה הבאה, ממתין, אולי, או שכבר בוצע. פרטים נוספים בלחיצה על הכותרת.",
  waiting: "לכל פריט: לדחוף עכשיו, לסגור, או לקבוע מתי לבדוק שוב (הוא יחזור לרשימה ביום הזה).",
  someday: "משהו מכאן מבשיל עכשיו? אפשר להעביר להבאות, או להפעיל פרויקט.",
  calendar: `מה מגיע ב־14 הימים הקרובים, כולל מה שבאיחור. כדאי לעבור גם על היומן.`,
};

function ListStep({ step, data, nextStep }: { step: Exclude<ReviewStep, "projects">; data: Data; nextStep?: ReviewStep }) {
  const from = href(step);
  const ix = indexOf(data);
  const { today } = ix;
  const rows = step === "calendar" ? calendarAhead(ix) : listTasks(ix, step, {});
  const somedayProjects = step === "someday" ? projectStates(data).filter((p) => p.status === "someday") : [];

  return (
    <>
      <main className="review-main single">
        <h1>{stepLabels[step]}</h1>
        <p className="hint">{stepHints[step]}</p>

        {rows.length === 0 && somedayProjects.length === 0 ? (
          <div className="empty-state">
            <CheckCircle2 size={40} strokeWidth={1.5} />
            <p>{step === "inbox" ? "התיבה ריקה." : step === "waiting" ? "אין פריטים שממתינים למעקב עכשיו." : "אין כאן כלום."}</p>
          </div>
        ) : step === "calendar" ? (
          <ul className="calendar-list">
            {rows.map((t) => (
              <li key={t.id}>
                <span className={`chip due ${t.dueDate! < today ? "due-overdue" : ""}`}>{relativeDue(t.dueDate!, today)}</span>
                <LocalLink href={`/tasks/${t.id}?from=${encodeURIComponent(from)}`}>{t.title}</LocalLink>
              </li>
            ))}
          </ul>
        ) : (
          <>
            <ul className="triage-list">
              {rows.map((t, i) => (
                <TriageItem key={t.id} task={t} from={from} today={today} index={i} total={rows.length} />
              ))}
            </ul>
            {rows.length > 1 && <p className="swipe-hint">החלק ימינה / שמאלה למשימה הבאה</p>}
            {somedayProjects.length > 0 && (
              <section className="review-box">
                <h3>פרויקטים באולי / מתישהו</h3>
                <ul className="someday-projects">
                  {somedayProjects.map((p) => (
                    <li key={p.id} style={{ "--hue": projectHue(p.id) } as React.CSSProperties}>
                      <span className="project-dot" />
                      <LocalLink href={`/projects/${p.id}`}>{p.name}</LocalLink>
                      <button type="button" onClick={() => editProject(p.id, { status: "active" })}>להפעיל</button>
                    </li>
                  ))}
                </ul>
              </section>
            )}
          </>
        )}
      </main>
      <StepFooter nextStep={nextStep} />
    </>
  );
}

function ProjectsStep({ projectId, data, nextStep }: { projectId: string | null; data: Data; nextStep?: ReviewStep }) {
  const ix = indexOf(data);
  const { today } = ix;
  const health = projectStates(data);
  const queue = queueOf(health);
  const reviewedToday = health.filter((p) => p.status === "active" && !p.needsReview && p.daysSinceReview === 0);
  const done = reviewedToday.length;
  // "Review now" from a project page may open a project that isn't due yet.
  const current = queue.find((p) => p.id === projectId) ?? health.find((p) => p.id === projectId && p.status === "active") ?? queue[0];

  if (!current) {
    return (
      <>
        <main className="review-main single">
          <div className="empty-state">
            <CheckCircle2 size={40} strokeWidth={1.5} />
            <p>כל הפרויקטים הפעילים מעודכנים{done ? `. ${done} נסקרו היום` : ""}.</p>
          </div>
        </main>
        <StepFooter nextStep={nextStep} />
      </>
    );
  }

  const position = queue.indexOf(current); // -1 when reviewing a project that isn't due
  const after = position === -1 ? queue[0] : queue[position + 1];
  const then = after ? href("projects", after.id) : nextStep ? href(nextStep) : "/projects";
  const from = href("projects", current.id);
  const open = tasksOf(ix, current.id).filter((t) => t.status !== "done");
  const top = open.filter((t) => !t.parentId);
  const blocked = blockedIds(top, current.sequential);
  const subtaskCount = (t: LocalTask) => open.filter((c) => c.parentId === t.id).length;
  const focus = focusOfProject(ix, current);

  return (
    <>
      <div className="review-body">
        <aside className="review-queue-side">
          <p className="queue-caption">
            {position === -1 ? "סקירה יזומה · לא בתור" : `פרויקטים לסקירה · ${position + 1} מתוך ${queue.length}`}
          </p>
          <ul>
            {queue.map((p, i) => (
              <li key={p.id}>
                <LocalLink href={href("projects", p.id)} className={`queue-item${p.id === current.id ? " current" : ""}`} style={{ "--hue": projectHue(p.id) } as React.CSSProperties}>
                  <span className="project-dot" />
                  <span className="queue-name">{p.name}</span>
                  <span className="queue-tag">{p.id === current.id ? "עכשיו" : i === position + 1 ? "הבא" : p.isStalled ? "תקוע" : ""}</span>
                </LocalLink>
              </li>
            ))}
            {reviewedToday.map((p) => (
              <li key={p.id}>
                <span className="queue-item reviewed" style={{ "--hue": projectHue(p.id) } as React.CSSProperties}>
                  <span className="project-dot" />
                  <span className="queue-name">{p.name}</span>
                  <span className="queue-tag">נסקר היום</span>
                </span>
              </li>
            ))}
          </ul>
          <div className="progress queue-progress" aria-label={`${done} מתוך ${done + queue.length} נסקרו`}>
            <span style={{ width: `${Math.round((done / (done + queue.length)) * 100)}%` }} />
          </div>
        </aside>

        <main className="review-main">
          <p className="queue-caption mobile-only">{position === -1 ? "סקירה יזומה" : `פרויקט ${position + 1} מתוך ${queue.length}`}</p>
          <div className="review-project-head" style={{ "--hue": projectHue(current.id) } as React.CSSProperties}>
            <h1>
              <span className="project-dot" />
              <LocalLink href={`/projects/${current.id}`}>{current.name}</LocalLink>
            </h1>
            <p className="hint">
              {current.daysSinceReview === null ? "סקירה ראשונה" : `נסקר לפני ${current.daysSinceReview} ימים`} · {open.length} משימות פתוחות
            </p>
            <div className="review-head-meta">
              <ReviewMeta project={current} />
              <ProjectStatusForm project={current} />
            </div>
          </div>

          <OutcomeCheck key={current.id} projectId={current.id} outcome={current.outcome} />

          <section className="review-box">
            <h3>2. כל משימה במקום הנכון?</h3>
            {top.length === 0 ? (
              <p className="hint">אין משימות פתוחות בפרויקט.</p>
            ) : (
              <ul className="triage-list">
                {top.map((t, i) => (
                  <TriageItem key={t.id} task={t} from={from} today={today} index={i} total={top.length} blocked={blocked.has(t.id)} subtaskCount={subtaskCount(t)} />
                ))}
              </ul>
            )}
            {top.length > 1 && <p className="swipe-hint">החלק ימינה / שמאלה למשימה הבאה</p>}
          </section>

          {current.isStalled ? (
            <section className="review-box stalled">
              <h3>3. אין פעולה הבאה זמינה: הפרויקט תקוע.</h3>
              <p className="hint">מה הצעד הפיזי הבא? הוסף אותו כאן, או העבר את הפרויקט לאולי / הושלם / בוטל.</p>
              <Capture status="next" projectId={current.id} placeholder="הפעולה הבאה לפרויקט" />
            </section>
          ) : (
            <p className="review-box ok">
              <Check size={16} /> <strong>3. יש פעולה הבאה ברורה.</strong> {focus.nextAction ? `"${focus.nextAction.title}"` : "הפרויקט לא תקוע."}
            </p>
          )}
        </main>
      </div>

      <StepFooter>
        <LocalLink href={then} className="button skip">דלג</LocalLink>
        <span className="footer-note">הסקירה הבאה: בעוד {current.reviewCadenceDays} ימים</span>
        <button
          type="button"
          className="primary"
          onClick={() => {
            markReviewed(current.id);
            go(then);
          }}
        >
          סמן כנסקר והמשך <ArrowLeft size={16} />
        </button>
      </StepFooter>
    </>
  );
}

function ProjectStatusForm({ project }: { project: ProjectState }) {
  return (
    <form
      key={`${project.id} ${project.status}`}
      className="status-form"
      onSubmit={(e) => {
        e.preventDefault();
        editProject(project.id, { status: new FormData(e.currentTarget).get("status") as ProjectState["status"] });
      }}
    >
      <select name="status" defaultValue={project.status} aria-label="סטטוס הפרויקט">
        {projectStatus.enumValues.map((s) => (
          <option key={s} value={s}>{projectStatusLabels[s]}</option>
        ))}
      </select>
      <button>עדכון</button>
    </form>
  );
}
