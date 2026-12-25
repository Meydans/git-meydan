import { ArrowDown, ArrowUp } from "lucide-react";
import { moveTask } from "@/app/actions";

export function MoveButtons({ id }: { id: string }) {
  return (
    <div className="move">
      {(["up", "down"] as const).map((direction) => (
        <form key={direction} action={moveTask}>
          <input type="hidden" name="id" value={id} />
          <input type="hidden" name="direction" value={direction} />
          <button className="icon-button" aria-label={direction === "up" ? "הזזה למעלה" : "הזזה למטה"}>
            {direction === "up" ? <ArrowUp size={16} /> : <ArrowDown size={16} />}
          </button>
        </form>
      ))}
    </div>
  );
}
