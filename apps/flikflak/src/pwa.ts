// Service worker registration and the install prompt (Chromium) / Add to Home Screen hint (iOS).
import { useSyncExternalStore } from "react";
import { isIOS, isStandalone } from "./lib/util";

let deferred: any = null;
const subs = new Set<() => void>();
const emit = () => subs.forEach((f) => f());

// a new version took over while this tab was open: the code running here is the old one
export let updateReady = false;
export function registerSW() {
  if (!("serviceWorker" in navigator) || location.hostname === "localhost" && !location.search.includes("sw")) return;
  const had = !!navigator.serviceWorker.controller;
  navigator.serviceWorker.addEventListener("controllerchange", () => { if (had) { updateReady = true; window.dispatchEvent(new Event("flikflak:update-ready")); } });
  navigator.serviceWorker.register("./sw.js", { scope: "./" }).then((reg) => {
    // tabs stay open for days on tablets: look for a new version whenever the app comes back
    document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") reg.update().catch(() => {}); });
    addEventListener("pageshow", () => { if (document.visibilityState === "visible") reg.update().catch(() => {}); });
    addEventListener("online", () => reg.update().catch(() => {}));
    window.setInterval(() => reg.update().catch(() => {}), 60 * 60 * 1000);
    addEventListener("pageshow", () => { if (document.visibilityState === "visible") reg.update().catch(() => {}); });
  }).catch(() => {});
}
// switch to the new version, but only when nothing is open (the shelf), so no work is interrupted
export function reloadIfUpdated() { if (updateReady) location.reload(); }

addEventListener("beforeinstallprompt", (e) => { e.preventDefault(); deferred = e; emit(); });
addEventListener("appinstalled", () => { deferred = null; emit(); });

export const useCanInstall = () => useSyncExternalStore((f) => { subs.add(f); return () => subs.delete(f); }, () => !!deferred);
export async function promptInstall() { if (!deferred) return; deferred.prompt(); await deferred.userChoice.catch(() => null); deferred = null; emit(); }

export function shouldShowIOSHint() {
  if (!isIOS() || isStandalone()) return false;
  try { return !localStorage.getItem("stap.iosHint"); } catch { return false; }
}
export function dismissIOSHint() { try { localStorage.setItem("stap.iosHint", "1"); } catch {} }
