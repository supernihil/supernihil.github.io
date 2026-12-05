// Service worker registration and the install prompt (Chromium) / Add to Home Screen hint (iOS).
import { useSyncExternalStore } from "react";
import { isIOS, isStandalone } from "./util";

let deferred: any = null;
const subs = new Set<() => void>();
const emit = () => subs.forEach((f) => f());

export function registerSW() {
  if (!("serviceWorker" in navigator) || location.hostname === "localhost" && !location.search.includes("sw")) return;
  navigator.serviceWorker.register("./sw.js", { scope: "./" }).catch(() => {});
}

addEventListener("beforeinstallprompt", (e) => { e.preventDefault(); deferred = e; emit(); });
addEventListener("appinstalled", () => { deferred = null; emit(); });

export const useCanInstall = () => useSyncExternalStore((f) => { subs.add(f); return () => subs.delete(f); }, () => !!deferred);
export async function promptInstall() { if (!deferred) return; deferred.prompt(); await deferred.userChoice.catch(() => null); deferred = null; emit(); }

export function shouldShowIOSHint() {
  if (!isIOS() || isStandalone()) return false;
  try { return !localStorage.getItem("chapbook.iosHint"); } catch { return false; }
}
export function dismissIOSHint() { try { localStorage.setItem("chapbook.iosHint", "1"); } catch {} }
