"use client";

import { SearchX } from "lucide-react";
import { LocalLink } from "@/components/local-link";
import { useLocal } from "@/lib/local/store";

// Links can outlive what they point to (e.g. in an old calendar event). A link to
// something new may also open before it has arrived here, so say so only after checking.
export function NotFound({ text, href, label }: { text: string; href: string; label: string }) {
  const { checked } = useLocal();
  if (!checked) return <div className="empty-state" role="status"><p>טוען…</p></div>;
  return (
    <div className="empty-state">
      <SearchX size={40} strokeWidth={1.5} />
      <p>{text}</p>
      <p>
        <LocalLink href={href} className="button">{label}</LocalLink>
      </p>
    </div>
  );
}
