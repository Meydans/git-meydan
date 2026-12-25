import type { Project } from "@/db/schema";

// Whether a project needs a review. Pure, so the server and the device share it.

const DAY_MS = 24 * 60 * 60 * 1000;

type Reviewable = Pick<Project, "status" | "reviewCadenceDays" | "stallAcknowledged"> & { lastReviewedAt: Date | string | null };

export type Health = {
  // Active, and no task in Next that's available now (not deferred, not blocked in a sequence).
  isStalled: boolean;
  // Active, and never reviewed or its last review is older than its cadence.
  isDueForReview: boolean;
  // When the next review is due; null means now (never reviewed).
  nextReviewAt: Date | null;
  daysSinceReview: number | null;
  // In the review queue: due, or stalled in a way the last review didn't already acknowledge.
  needsReview: boolean;
};
export type ProjectHealth = Project & Health;

export function healthOf<P extends Reviewable>(project: P, hasNextAction: boolean, now = new Date()): P & Health {
  const active = project.status === "active";
  const isStalled = active && !hasNextAction;
  const lastReviewedAt = project.lastReviewedAt === null ? null : new Date(project.lastReviewedAt);
  const nextReviewAt = lastReviewedAt ? new Date(lastReviewedAt.getTime() + project.reviewCadenceDays * DAY_MS) : null;
  const isDueForReview = active && (nextReviewAt === null || nextReviewAt <= now);
  const daysSinceReview = lastReviewedAt ? Math.floor((now.getTime() - lastReviewedAt.getTime()) / DAY_MS) : null;
  const needsReview = isDueForReview || (isStalled && !project.stallAcknowledged);
  return { ...project, isStalled, isDueForReview, nextReviewAt, daysSinceReview, needsReview };
}

// The review queue: stalled projects first, then the longest overdue (never reviewed first).
export function queueOf<H extends Health>(health: H[]) {
  return health.filter((p) => p.needsReview).sort(
    (a, b) =>
      Number(b.isStalled) - Number(a.isStalled) ||
      (a.nextReviewAt?.getTime() ?? -Infinity) - (b.nextReviewAt?.getTime() ?? -Infinity),
  );
}
