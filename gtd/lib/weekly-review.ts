// The weekly review walks five steps in this order. Each step's count is what still needs
// attention there; the first three are "clear" at zero.
export const REVIEW_STEPS = ["inbox", "waiting", "projects", "someday", "calendar"] as const;
export type ReviewStep = (typeof REVIEW_STEPS)[number];

export const stepLabels: Record<ReviewStep, string> = {
  inbox: "ריקון תיבת איסוף",
  waiting: "ממתין ל…",
  projects: "פרויקטים",
  someday: "אולי / מתישהו",
  calendar: "לוח שנה קדימה",
};

export const clearable = (step: ReviewStep) => step === "inbox" || step === "waiting" || step === "projects";

// How far the calendar step looks ahead, in days.
export const CALENDAR_DAYS = 14;
