import { AppShell } from "@/components/app-shell";
import { financeConfigured } from "@/db/finance";
import { lastSnapshotAt } from "@/lib/finance/store";
import { requireSession } from "@/lib/session";

// The quarterly finance update is due when there has been no snapshot for 90 days. The finance
// database is optional and separate, so a problem there must never break the GTD pages.
async function financeUpdateDue() {
  if (!financeConfigured()) return false;
  try {
    const last = await lastSnapshotAt();
    return !last || Date.now() - last.getTime() > 90 * 864e5;
  } catch {
    return false;
  }
}

// Holds no GTD data (the screens have their own copy), so the service worker can open any page
// from its cache.
export default async function AppLayout({ children }: { children: React.ReactNode }) {
  await requireSession();
  return <AppShell financeDue={await financeUpdateDue()}>{children}</AppShell>;
}
