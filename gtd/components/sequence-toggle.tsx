import { ListOrdered, Shuffle } from "lucide-react";

export function SequenceToggle({ sequential, onChange, title }: { sequential: boolean; onChange: (sequential: boolean) => void; title?: string }) {
  return (
    <div className="sequence-toggle">
      <button type="button" className={sequential ? "on" : undefined} aria-pressed={sequential} title={title} onClick={() => onChange(!sequential)}>
        {sequential ? <ListOrdered size={15} /> : <Shuffle size={15} />}
        {sequential ? "ברצף" : "במקביל"}
      </button>
    </div>
  );
}
