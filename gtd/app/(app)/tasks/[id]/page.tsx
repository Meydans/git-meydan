import { Suspense } from "react";
import { Screen } from "@/components/screens";
import { requireSession } from "@/lib/session";

// Only a shell: the screen is drawn from the device's copy of the data.
export default async function Page() {
  await requireSession();
  return (
    <Suspense>
      <Screen />
    </Suspense>
  );
}
