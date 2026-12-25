"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ComponentProps } from "react";
import { isList } from "@/lib/lists";

// A link to a list. Between two lists nothing is needed from the server (they're drawn from the
// device's copy), so it only changes the URL: instant, and works with no network.
export function ListLink({ href, ...props }: ComponentProps<typeof Link> & { href: string }) {
  const onList = isList(usePathname().slice(1));
  return (
    <Link
      {...props}
      href={href}
      onClick={(e) => {
        if (!onList || !isList(href.slice(1)) || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
        e.preventDefault();
        window.history.pushState(null, "", href);
        window.scrollTo(0, 0);
      }}
    />
  );
}
