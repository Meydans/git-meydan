"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import { ClipboardCheck, FolderKanban, LogOut, Menu, Wallet, X } from "lucide-react";
import { logout } from "@/app/actions";
import { clearOfflinePages } from "@/components/offline-status";
import { ListLink } from "@/components/list-link";
import { InstallButton } from "@/components/pwa";
import { listIcons } from "@/components/icons";
import { listLabels, lists, type ListKey } from "@/lib/lists";
import { shellNumbers } from "@/lib/local/lists";
import { clear, useLocal } from "@/lib/local/store";

type Props = {
  counts: Record<ListKey, number>;
  overdue: number;
  activeProjects: number;
  reviewDue: number;
  financeDue: boolean; // the quarterly finance update is due
  done: { today: number; week: boolean[] }; // completions today, and per day for the last 7
};

// Hidden lists (done) don't need a count badge; open lists do.
const showCount = (list: ListKey) => list !== "done";

export function Sidebar({ financeDue, ...fromServer }: Props) {
  const { data, ready, queued } = useLocal();
  // The server's numbers until the device's own copy is loaded.
  const { counts, overdue, activeProjects, reviewDue, done } = ready ? shellNumbers(data) : fromServer;
  const pathname = usePathname();
  // Remember which page the drawer was opened on, so navigating closes it.
  const [openOn, setOpenOn] = useState<string | null>(null);
  const open = openOn === pathname;
  const setOpen = (value: boolean) => setOpenOn(value ? pathname : null);

  const current = lists.find((l) => pathname === `/${l}`);
  const title = current
    ? listLabels[current]
    : pathname.startsWith("/projects")
      ? "פרויקטים"
      : pathname.startsWith("/review")
        ? "סקירה"
        : pathname.startsWith("/finance")
          ? "איפה אנחנו עומדים"
          : "GTD";

  return (
    <>
      <header className="topbar">
        <button className="icon-button" onClick={() => setOpen(true)} aria-label="תפריט">
          <Menu size={22} />
        </button>
        <span className="topbar-title">{title}</span>
      </header>

      {open && <div className="scrim" onClick={() => setOpen(false)} />}

      <aside className={`sidebar${open ? " sidebar-open" : ""}`}>
        <div className="sidebar-head">
          <span className="brand">GTD</span>
          <button className="icon-button sidebar-close" onClick={() => setOpen(false)} aria-label="סגירה">
            <X size={20} />
          </button>
        </div>

        <nav className="sidebar-nav">
          {lists.map((list) => {
            const Icon = listIcons[list];
            const active = pathname === `/${list}`;
            return (
              <ListLink key={list} href={`/${list}`} className={`nav-item nav-${list}`} aria-current={active ? "page" : undefined}>
                <Icon size={20} />
                <span>{listLabels[list]}</span>
                {list === "scheduled" && overdue > 0 ? (
                  <span className="badge badge-alert" title="באיחור">{overdue}</span>
                ) : (
                  showCount(list) && counts[list] > 0 && <span className="badge">{counts[list]}</span>
                )}
              </ListLink>
            );
          })}
          <div className="nav-sep" />
          <Link href="/projects" className="nav-item" aria-current={pathname.startsWith("/projects") ? "page" : undefined}>
            <FolderKanban size={20} />
            <span>פרויקטים</span>
            {activeProjects > 0 && <span className="badge">{activeProjects}</span>}
          </Link>
          <Link href="/review" className="nav-item nav-review" aria-current={pathname.startsWith("/review") ? "page" : undefined}>
            <ClipboardCheck size={20} />
            <span>סקירה</span>
            {reviewDue > 0 && <span className="badge badge-review" title="פרויקטים שממתינים לסקירה">{reviewDue}</span>}
          </Link>
          <Link href="/finance" className="nav-item" aria-current={pathname.startsWith("/finance") ? "page" : undefined}>
            <Wallet size={20} />
            <span>איפה אנחנו עומדים</span>
            {financeDue && <span className="badge badge-review" title="הגיע הזמן לעדכון הרבעוני">!</span>}
          </Link>
        </nav>

        <section className="today-card" aria-label="היום">
          <span className="today-label">היום</span>
          <div className="today-main">
            <strong className="today-count">{done.today}</strong>
            <span className="today-text">{done.today === 1 ? "משימה הושלמה" : "משימות הושלמו"}</span>
          </div>
          <div className="today-week" role="img" aria-label={`${done.week.filter(Boolean).length} מתוך 7 הימים האחרונים עם משימה שהושלמה`}>
            {done.week.map((on, i) => (
              <span key={i} className={on ? "on" : undefined} />
            ))}
          </div>
        </section>

        <div className="sidebar-foot">
          <InstallButton />
          <form action={logout} onSubmit={(e) => {
            if (queued.length > 0 && !confirm("יש שינויים שעוד לא נשלחו לשרת, והם יימחקו ביציאה. לצאת בכל זאת?")) return e.preventDefault();
            void clearOfflinePages();
            void clear();
          }}>
            <button className="nav-item">
              <LogOut size={20} />
              <span>יציאה</span>
            </button>
          </form>
        </div>
      </aside>
    </>
  );
}
