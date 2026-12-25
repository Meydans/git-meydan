"use client";

import { useEffect, useState } from "react";
import { Download } from "lucide-react";

type InstallPromptEvent = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: "accepted" | "dismissed" }> };

// Registers the service worker once per page load (production only, so dev builds aren't cached).
export function ServiceWorker() {
  useEffect(() => {
    if (process.env.NODE_ENV !== "production" || !("serviceWorker" in navigator)) return;
    navigator.serviceWorker.register("/sw.js", { scope: "/", updateViaCache: "none" }).catch(() => {});
  }, []);
  return null;
}

// Android/Chrome offers installation through beforeinstallprompt; the button appears only then.
export function InstallButton() {
  const [prompt, setPrompt] = useState<InstallPromptEvent | null>(null);

  useEffect(() => {
    const onPrompt = (e: Event) => {
      e.preventDefault();
      setPrompt(e as InstallPromptEvent);
    };
    const onInstalled = () => setPrompt(null);
    window.addEventListener("beforeinstallprompt", onPrompt);
    window.addEventListener("appinstalled", onInstalled);
    return () => {
      window.removeEventListener("beforeinstallprompt", onPrompt);
      window.removeEventListener("appinstalled", onInstalled);
    };
  }, []);

  if (!prompt) return null;
  return (
    <button
      className="nav-item install"
      onClick={async () => {
        await prompt.prompt();
        await prompt.userChoice;
        setPrompt(null);
      }}
    >
      <Download size={20} />
      <span>התקנת האפליקציה</span>
    </button>
  );
}

// Asks the service worker to keep a page for every screen, so each one opens with no network.
export function keepPages() {
  navigator.serviceWorker?.ready.then((registration) => registration.active?.postMessage("warm")).catch(() => {});
}

// On sign-out, or when the session has ended.
export async function clearOfflinePages() {
  try {
    const keys = await caches.keys();
    await Promise.all(keys.filter((key) => key.startsWith("gtd-pages-")).map((key) => caches.delete(key)));
  } catch {
    // No Cache Storage: nothing was saved.
  }
}
