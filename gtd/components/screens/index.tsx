"use client";

import { usePathname } from "next/navigation";
import { isList } from "@/lib/lists";
import { useLocal } from "@/lib/local/store";
import { ListScreen } from "./list-screen";
import { ProjectScreen } from "./project-screen";
import { ProjectsScreen } from "./projects-screen";
import { ReviewScreen } from "./review-screen";
import { TaskScreen } from "./task-screen";

// The screen for the current URL, drawn from the device's copy. Every page renders this one
// component, and it follows the URL itself, so moving around never waits for the server.
export function Screen() {
  const path = usePathname();
  const { data, ready, sync } = useLocal();

  // Only on a device's first visit: the copy hasn't arrived yet.
  if (!ready)
    return (
      <div className="empty-state" role="status">
        <p>{sync === "offline" || sync === "error" ? "צריך חיבור פעם אחת כדי להוריד את המשימות למכשיר." : "טוען…"}</p>
      </div>
    );

  const [, section, id] = path.split("/");
  if (isList(section)) return <ListScreen list={section} data={data} />;
  if (section === "review") return <ReviewScreen data={data} />;
  if (section === "tasks") return <TaskScreen key={id} id={id} data={data} />;
  if (section === "projects") return id ? <ProjectScreen key={id} id={id} data={data} /> : <ProjectsScreen data={data} />;
  return null;
}
