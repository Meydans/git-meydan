"use server";

import { redirect } from "next/navigation";
import { endSession } from "@/lib/session";

// The app changes its data through the device's copy (lib/local) and /api/sync, not here.
export async function logout() {
  await endSession();
  redirect("/login");
}
