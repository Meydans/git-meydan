import { notFound } from "next/navigation";
import { Suspense } from "react";
import { ListView } from "@/components/list-view";
import { isList } from "@/lib/lists";
import { requireSession } from "@/lib/session";

// Only a shell: the list itself is drawn from the device's copy of the data, so the service
// worker can open this page from its cache.
export default async function ListPage({ params }: PageProps<"/[list]">) {
  await requireSession();
  if (!isList((await params).list)) notFound();
  return (
    <Suspense>
      <ListView />
    </Suspense>
  );
}
