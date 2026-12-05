// Danish is the primary language. Other European languages are picked from the browser's locale
// or the language selector, and loaded on demand (each is a small JSON chunk, precached offline).
import { useSyncExternalStore } from "react";
import da from "./locales/da.json";

export type Dict = Record<string, string>;

const ALL_LANGUAGES: { code: string; name: string }[] = [
  { code: "da", name: "Dansk" },
  { code: "bg", name: "Български" },
  { code: "ca", name: "Català" },
  { code: "cs", name: "Čeština" },
  { code: "de", name: "Deutsch" },
  { code: "el", name: "Ελληνικά" },
  { code: "en", name: "English" },
  { code: "es", name: "Español" },
  { code: "et", name: "Eesti" },
  { code: "eu", name: "Euskara" },
  { code: "fi", name: "Suomi" },
  { code: "fo", name: "Føroyskt" },
  { code: "fr", name: "Français" },
  { code: "ga", name: "Gaeilge" },
  { code: "gl", name: "Galego" },
  { code: "hr", name: "Hrvatski" },
  { code: "hu", name: "Magyar" },
  { code: "is", name: "Íslenska" },
  { code: "it", name: "Italiano" },
  { code: "lb", name: "Lëtzebuergesch" },
  { code: "lt", name: "Lietuvių" },
  { code: "lv", name: "Latviešu" },
  { code: "mk", name: "Македонски" },
  { code: "mt", name: "Malti" },
  { code: "nb", name: "Norsk" },
  { code: "nl", name: "Nederlands" },
  { code: "pl", name: "Polski" },
  { code: "pt", name: "Português" },
  { code: "ro", name: "Română" },
  { code: "ru", name: "Русский" },
  { code: "sk", name: "Slovenčina" },
  { code: "sl", name: "Slovenščina" },
  { code: "sq", name: "Shqip" },
  { code: "sr", name: "Српски" },
  { code: "sv", name: "Svenska" },
  { code: "tr", name: "Türkçe" },
  { code: "uk", name: "Українська" },
  { code: "cy", name: "Cymraeg" },
];

const loaders = import.meta.glob<{ default: Dict }>("./locales/*.json");
// only languages that have a translation file are offered; more can be dropped into locales-src later
export const LANGUAGES = ALL_LANGUAGES.filter((l) => `./locales/${l.code}.json` in loaders);
const ALIASES: Record<string, string> = { no: "nb", nn: "nb", sh: "sr", bs: "hr" };

let lang = "da";
let dict: Dict = da as Dict;
let fallback: Dict = da as Dict;
let version = 0;
const subs = new Set<() => void>();

export function detectLanguage(): string {
  try {
    const saved = localStorage.getItem("chapbook.lang");
    if (saved && LANGUAGES.some((l) => l.code === saved)) return saved;
  } catch {}
  for (const l of navigator.languages || [navigator.language]) {
    const base = l.toLowerCase().split("-")[0];
    const code = ALIASES[base] || base;
    if (LANGUAGES.some((x) => x.code === code)) return code;
  }
  return "da";
}

export async function setLanguage(code: string, remember = true) {
  const load = loaders[`./locales/${code}.json`];
  if (!load) code = "da";
  dict = code === "da" ? (da as Dict) : (await loaders[`./locales/${code}.json`]()).default;
  if (code !== "da" && code !== "en" && fallback === da) {
    try { fallback = (await loaders["./locales/en.json"]()).default; } catch {}
  }
  lang = code;
  document.documentElement.lang = code;
  if (remember) try { localStorage.setItem("chapbook.lang", code); } catch {}
  version++;
  subs.forEach((f) => f());
}

export function t(key: string, vars?: Record<string, string | number>) {
  let s = dict[key] ?? fallback[key] ?? (da as Dict)[key] ?? key;
  if (vars) for (const [k, v] of Object.entries(vars)) s = s.replaceAll(`{${k}}`, String(v));
  return s;
}

export const currentLanguage = () => lang;

export function useT() {
  useSyncExternalStore((f) => { subs.add(f); return () => subs.delete(f); }, () => version);
  return t;
}
