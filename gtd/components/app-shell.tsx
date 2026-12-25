"use client";

import { usePathname } from "next/navigation";
import { Celebrations } from "@/components/celebrate";
import { Sidebar } from "@/components/sidebar";
import { SyncStatus } from "@/components/sync-status";
import { TabBar } from "@/components/tab-bar";

// What surrounds a screen. The weekly review is in focus mode: no sidebar or tab bar, only the
// task at hand.
export function AppShell({ financeDue, children }: { financeDue: boolean; children: React.ReactNode }) {
  const focus = usePathname().startsWith("/review");
  if (focus)
    return (
      <div className="focus-shell">
        <SyncStatus />
        {children}
        <Celebrations />
      </div>
    );
  return (
    <div className="shell">
      <Sidebar financeDue={financeDue} />
      <main className="content">
        <SyncStatus />
        {children}
      </main>
      <TabBar />
      <Celebrations />
    </div>
  );
}
