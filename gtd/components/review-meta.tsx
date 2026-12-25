import { CalendarClock, History } from "lucide-react";
import { editProject } from "@/lib/local/edits";
import type { ProjectState } from "@/lib/local/lists";

const CADENCES = [1, 3, 7, 14, 30, 60, 90];

export function reviewedLabel(days: number | null) {
  if (days === null) return "לא נסקר מעולם";
  if (days === 0) return "נסקר היום";
  if (days === 1) return "נסקר אתמול";
  return `נסקר לפני ${days} ימים`;
}

const DAY_MS = 24 * 60 * 60 * 1000;

// The short review state on a project card: never reviewed, due, or when the next review comes.
export function reviewBadge(project: ProjectState, now = new Date()) {
  if (project.status !== "active") return null;
  if (project.daysSinceReview === null) return { text: "טרם נסקר", due: true };
  if (project.isDueForReview) return { text: `לסקירה · ${reviewedLabel(project.daysSinceReview)}`, due: true };
  const days = Math.max(1, Math.ceil((project.nextReviewAt!.getTime() - now.getTime()) / DAY_MS));
  return { text: `${reviewedLabel(project.daysSinceReview)} · הבא ${days === 1 ? "מחר" : `בעוד ${days} ימים`}`, due: false };
}

// How often to review, editable in place.
export function CadenceForm({ project, label, children }: { project: ProjectState; label: (days: number) => string; children: (select: React.ReactNode) => React.ReactNode }) {
  const days = project.reviewCadenceDays;
  const options = CADENCES.includes(days) ? CADENCES : [...CADENCES, days].sort((a, b) => a - b);
  return (
    <form
      key={days}
      className="cadence"
      onSubmit={(e) => {
        e.preventDefault();
        editProject(project.id, { reviewCadenceDays: Number(new FormData(e.currentTarget).get("reviewCadenceDays")) });
      }}
    >
      {children(
        <select name="reviewCadenceDays" defaultValue={days} aria-label="תדירות סקירה">
          {options.map((d) => (
            <option key={d} value={d}>{label(d)}</option>
          ))}
        </select>,
      )}
    </form>
  );
}

// Days since the last review, and the cadence.
export function ReviewMeta({ project }: { project: ProjectState }) {
  return (
    <div className="review-meta">
      <span className={`chip${project.isDueForReview ? " due-overdue" : ""}`}>
        <History size={13} /> {reviewedLabel(project.daysSinceReview)}
      </span>
      <CadenceForm project={project} label={(d) => (d === 1 ? "יום" : `${d} ימים`)}>
        {(select) => (
          <>
            <CalendarClock size={13} />
            <label>סקירה כל {select}</label>
            <button className="link-button">עדכון</button>
          </>
        )}
      </CadenceForm>
    </div>
  );
}
