"use client";

import { toast } from "@/components/celebrate";
import { addTask } from "./edits";
import { snapshotOf } from "./snapshot";
import { taskFromShared } from "./shared-text";
import type { Data } from "./model";

// The Android app's native side (gtd/android, GtdPlugin.java). Its bridge exists only inside the
// app; everywhere else all of this does nothing.
type Native = {
  update(options: { snapshot: string }): Promise<void>;
  clear(): Promise<void>;
  takeShared(): Promise<{ items: { text: string; subject?: string }[] }>;
  addListener(event: "shared", listener: () => void): unknown;
};
const native = () => (typeof window === "undefined" ? undefined : (window as { Capacitor?: { Plugins?: { Gtd?: Native } } }).Capacitor?.Plugins?.Gtd);

let timer: ReturnType<typeof setTimeout> | undefined;
let sent = "";

// Brings the widget and the reminders up to date. Waits a moment, so a burst of edits counts as one.
export function updateDevice(data: Data) {
  if (!native()) return;
  clearTimeout(timer);
  timer = setTimeout(() => {
    const snapshot = JSON.stringify(snapshotOf(data));
    if (snapshot === sent) return;
    sent = snapshot;
    void native()?.update({ snapshot });
  }, 500);
}

// Turns what was shared to the app into inbox items, now and whenever more arrives.
export function receiveShared() {
  const take = async () => {
    const { items } = await native()!.takeShared();
    const tasks = items.flatMap((item) => taskFromShared(item) ?? []);
    for (const task of tasks) addTask({ ...task, status: "inbox" });
    if (tasks.length > 0) toast(tasks.length === 1 ? "נוסף לתיבת האיסוף" : `${tasks.length} פריטים נוספו לתיבת האיסוף`);
  };
  if (!native()) return;
  native()!.addListener("shared", () => void take());
  void take();
}

// On sign-out, or when the session has ended.
export async function clearDevice() {
  clearTimeout(timer);
  sent = "";
  await native()?.clear();
}
