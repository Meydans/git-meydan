"use client";

import { ArrowDown, ArrowUp } from "lucide-react";
import { moveTask } from "@/lib/local/edits";

export function MoveButtons({ id }: { id: string }) {
  return (
    <div className="move">
      {(["up", "down"] as const).map((direction) => (
        <button key={direction} type="button" className="icon-button" aria-label={direction === "up" ? "הזזה למעלה" : "הזזה למטה"} onClick={() => moveTask(id, direction)}>
          {direction === "up" ? <ArrowUp size={16} /> : <ArrowDown size={16} />}
        </button>
      ))}
    </div>
  );
}
