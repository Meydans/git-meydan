"use client";

import { usePathname, useRouter } from "next/navigation";
import { useEffect } from "react";
import { CloudOff, RefreshCw } from "lucide-react";
import { toast } from "@/components/celebrate";
import { clearOfflinePages } from "@/components/offline-status";
import { isList } from "@/lib/lists";
import { onSent, start, sync, useLocal } from "@/lib/local/store";

// Keeps the device's copy in sync, and says so when something is still waiting to be sent.
// stamp: changes whenever the server redraws the layout, so its own edits reach the copy too.
export function SyncStatus({ stamp }: { stamp?: string }) {
  const router = useRouter();
  const pathname = usePathname();
  const onList = isList(pathname.slice(1));
  const { queued, sync: state } = useLocal();

  useEffect(() => {
    start({
      refused: (count) => toast(count === 1 ? "שינוי אחד לא התקבל בשרת ובוטל" : `${count} שינויים לא התקבלו בשרת ובוטלו`),
      signedOut: () => {
        const { pathname, search } = window.location;
        const next = pathname === "/offline" ? "/" : pathname + search;
        // A full page load on purpose: it drops the screen drawn from the cache.
        // eslint-disable-next-line @next/next/no-location-assign-relative-destination
        void clearOfflinePages().then(() => window.location.assign(`/login?next=${encodeURIComponent(next)}`));
      },
    });
  }, []);

  useEffect(() => {
    if (stamp) void sync();
  }, [stamp]);

  // Lists redraw from the copy; a screen the server draws has to ask again.
  useEffect(() => (onList || !stamp ? undefined : onSent(() => router.refresh())), [onList, stamp, router]);

  if (state !== "offline" && !(state === "error" && queued.length > 0)) return null;
  // Off the lists, a cached page has its own notice; this one is only about what's waiting.
  if (!onList && queued.length === 0) return null;

  const added = queued.filter((c) => c.op === "create");
  return (
    <section className="pending" role="status">
      <div className="pending-head">
        <CloudOff size={18} />
        <strong>
          {state === "offline" ? "אין חיבור" : "השרת לא זמין"}
          {queued.length > 0 && ` · ${queued.length === 1 ? "שינוי אחד ממתין" : `${queued.length} שינויים ממתינים`}`}
        </strong>
        {state === "error" && (
          <button className="pending-action" onClick={() => void sync()}>
            <RefreshCw size={14} /> סנכרון
          </button>
        )}
      </div>
      <p className="pending-note">אפשר להמשיך לעבוד. הכול נשמר במכשיר ויסתנכרן לבד כשהחיבור יחזור.</p>
      {!onList && added.length > 0 && <ul>{added.map((c) => <li key={c.id}>{c.fields.title}</li>)}</ul>}
    </section>
  );
}
