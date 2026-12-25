"use client";

import { usePathname, useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { CircleHelp, Search, X } from "lucide-react";
import { contextIcons } from "@/components/icons";
import type { Project, Task } from "@/db/schema";
import { taskContext } from "@/db/schema";
import { contextLabels } from "@/lib/labels";

type Props = {
  projects: Pick<Project, "id" | "name">[];
  contextCounts: Partial<Record<NonNullable<Task["context"]>, number>>;
  withoutContext?: number; // shows a "no context" filter (Next list)
};

// Filters live in the URL so a filtered list can be bookmarked and survives a refresh.
// The list is drawn on the device, so changing the URL is all it takes: no trip to the server.
export function FilterBar({ projects, contextCounts, withoutContext }: Props) {
  const pathname = usePathname();
  const params = useSearchParams();
  const [q, setQ] = useState(params.get("q") ?? "");

  const update = (key: string, value: string | null) => {
    const next = new URLSearchParams(params);
    if (value) next.set(key, value);
    else next.delete(key);
    window.history.replaceState(null, "", `${pathname}${next.size ? `?${next}` : ""}`);
  };

  useEffect(() => {
    if (q === (params.get("q") ?? "")) return;
    const timer = setTimeout(() => update("q", q.trim() || null), 250);
    return () => clearTimeout(timer);
  });

  const context = params.get("context");
  const projectId = params.get("project");
  const active = !!(context || projectId || q);

  return (
    <div className="filters">
      <label className="search">
        <Search size={16} aria-hidden />
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="חיפוש" aria-label="חיפוש" />
      </label>
      <div className="filter-chips">
        {taskContext.enumValues.map((c) => {
          const Icon = contextIcons[c];
          const on = context === c;
          return (
            <button key={c} className={`chip-toggle ctx-${c.slice(1)}${on ? " on" : ""}`} aria-pressed={on} onClick={() => update("context", on ? null : c)}>
              <Icon size={14} />
              {contextLabels[c]}
              {contextCounts[c] ? <span className="chip-count">{contextCounts[c]}</span> : null}
            </button>
          );
        })}
        {withoutContext !== undefined && (withoutContext > 0 || context === "none") && (
          <button className={`chip-toggle no-ctx${context === "none" ? " on" : ""}`} aria-pressed={context === "none"} onClick={() => update("context", context === "none" ? null : "none")}>
            <CircleHelp size={14} />
            ללא הקשר
            <span className="chip-count">{withoutContext}</span>
          </button>
        )}
        {projects.length > 0 && (
          <select className="chip-select" value={projectId ?? ""} onChange={(e) => update("project", e.target.value || null)} aria-label="פרויקט">
            <option value="">כל הפרויקטים</option>
            {projects.map((p) => (
              <option key={p.id} value={p.id}>{p.name}</option>
            ))}
          </select>
        )}
        {active && (
          <button className="chip-toggle clear" onClick={() => { setQ(""); window.history.replaceState(null, "", pathname); }}>
            <X size={14} />
            ניקוי
          </button>
        )}
      </div>
    </div>
  );
}
