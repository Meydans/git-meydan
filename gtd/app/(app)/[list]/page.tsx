import { notFound } from "next/navigation";
import { Suspense } from "react";
import { Screen } from "@/components/screens";
import { isList } from "@/lib/lists";
import { requireSession } from "@/lib/session";

// Only a shell: the list is drawn from the device's copy of the data.
export default async function ListPage({ params }: PageProps<"/[list]">) {
  await requireSession();
  if (!isList((await params).list)) notFound();
  return (
    <Suspense>
      <Screen />
    </Suspense>
  );
}
