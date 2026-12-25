"use client";

import { usePathname } from "next/navigation";
import { useEffect } from "react";
import { CloudOff, RefreshCw } from "lucide-react";
import { toast } from "@/components/celebrate";
import { clearOfflinePages, keepPages } from "@/components/pwa";
import { clearDevice, receiveShared, updateDevice } from "@/lib/local/android";
import { endRecoveredStalls } from "@/lib/local/edits";
import { isLocalPath } from "@/lib/local/routes";
import { start, sync, useLocal } from "@/lib/local/store";

// Keeps the device's copy in sync, and says so when something is still waiting to be sent.
export function SyncStatus() {
  const onScreen = isLocalPath(usePathname());
  const { data, ready, queued, sync: state } = useLocal();

  useEffect(() => {
    start({
      refused: (count) => toast(count === 1 ? "שינוי אחד לא התקבל בשרת ובוטל" : `${count} שינויים לא התקבלו בשרת ובוטלו`),
      signedOut: () => {
        const { pathname, search } = window.location;
        const next = pathname === "/offline" ? "/" : pathname + search;
        // A full page load on purpose: it drops the screen drawn from the cache.
        // eslint-disable-next-line @next/next/no-location-assign-relative-destination
        void Promise.all([clearOfflinePages(), clearDevice()]).then(() => window.location.assign(`/login?next=${encodeURIComponent(next)}`));
      },
    });
  }, []);

  useEffect(() => {
    if (onScreen) keepPages();
  }, [onScreen]);

  useEffect(() => {
    if (!ready) return;
    endRecoveredStalls();
    updateDevice(data);
  }, [data, ready]);

  useEffect(() => {
    if (ready) receiveShared();
  }, [ready]);

  if (state !== "offline" && !(state === "error" && queued.length > 0)) return null;
  // The offline screen says so itself; there it's only about what's waiting.
  if (!onScreen && queued.length === 0) return null;

  const added = queued.filter((c) => c.entity === "task" && c.op === "create");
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
      {!onScreen && added.length > 0 && <ul>{added.map((c) => <li key={c.id}>{c.fields.title}</li>)}</ul>}
    </section>
  );
}
