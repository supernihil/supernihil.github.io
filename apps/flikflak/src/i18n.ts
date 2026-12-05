// Danish first, English second. Strings live in strings.ts; a unit test checks both have every key used.
import { useSyncExternalStore } from "react";
import { STRINGS, type Lang } from "./strings";

let lang: Lang = detect();
let version = 0;
const subs = new Set<() => void>();

function detect(): Lang {
  try { const s = localStorage.getItem("stap.lang"); if (s === "da" || s === "en") return s; } catch {}
  const l = (typeof navigator !== "undefined" && (navigator.languages?.[0] || navigator.language)) || "da";
  return /^(da|nb|nn|no|sv|fo|is|kl)/i.test(l) ? "da" : "en";
}
export function setLanguage(l: Lang) {
  lang = l;
  try { localStorage.setItem("stap.lang", l); } catch {}
  document.documentElement.lang = l;
  version++;
  subs.forEach((f) => f());
}
export const currentLanguage = () => lang;
export function t(key: string, vars?: Record<string, string | number>) {
  let s = STRINGS[lang][key] ?? STRINGS.da[key] ?? key;
  if (vars) for (const [k, v] of Object.entries(vars)) s = s.replaceAll(`{${k}}`, String(v));
  return s;
}
export function useT() {
  useSyncExternalStore((f) => { subs.add(f); return () => subs.delete(f); }, () => version);
  return t;
}
