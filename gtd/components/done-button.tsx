"use client";

import { Check } from "lucide-react";
import { celebrate, confettiAt } from "@/components/celebrate";
import { completeTask, editTask } from "@/lib/local/edits";

type Props = { id: string; done: boolean; openSubtasks?: number; small?: boolean };

// Completing a parent also completes its open subtasks, so ask first. Completing pops a little
// confetti and a toast; reopening is quiet.
export function DoneButton({ id, done, openSubtasks = 0, small }: Props) {
  return (
    <button
      type="button"
      className={small ? "mini-check" + (done ? " is-checked" : "") : "checkbox"}
      aria-label={done ? "החזרה לפעולות הבאות" : "סימון כהושלם"}
      onClick={(e) => {
        if (done) return editTask(id, { status: "next" });
        if (openSubtasks > 0 && !confirm(`להשלים גם ${openSubtasks} תתי־משימות פתוחות?`)) return;
        confettiAt(e.currentTarget);
        celebrate(completeTask(id));
      }}
    >
      <Check size={small ? 11 : 14} strokeWidth={3} />
    </button>
  );
}
