"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ComponentProps } from "react";
import { go, isLocalPath } from "@/lib/local/routes";

// A link to a screen of the app. Between two local screens it doesn't go through the server.
export function LocalLink({ href, ...props }: ComponentProps<typeof Link> & { href: string }) {
  const here = isLocalPath(usePathname());
  return (
    <Link
      {...props}
      href={href}
      prefetch={false}
      onClick={(e) => {
        if (!here || !isLocalPath(href) || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
        e.preventDefault();
        go(href);
      }}
    />
  );
}
