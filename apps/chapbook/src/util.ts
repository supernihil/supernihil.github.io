export const uid = () => {
  const b = crypto.getRandomValues(new Uint8Array(10));
  return Array.from(b, (x) => x.toString(36).padStart(2, "0")).join("").slice(0, 16);
};
export const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));
export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export function fmtBytes(n: number, locale?: string) {
  const units = ["B", "KB", "MB", "GB"];
  let i = 0;
  while (n >= 1024 && i < units.length - 1) { n /= 1024; i++; }
  return `${new Intl.NumberFormat(locale, { maximumFractionDigits: n < 10 && i > 0 ? 1 : 0 }).format(n)} ${units[i]}`;
}

export function slugify(s: string) {
  const map: Record<string, string> = { æ: "ae", ø: "o", å: "a", ß: "ss", œ: "oe", ð: "d", þ: "th", ł: "l", đ: "d", ı: "i" };
  return (s || "book").toLowerCase().replace(/[æøåßœðþłđı]/g, (c) => map[c]).normalize("NFKD").replace(/[̀-ͯ]/g, "").toLowerCase()
    .replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60) || "book";
}

export const dateStamp = (d = new Date()) =>
  `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, "0")}${String(d.getDate()).padStart(2, "0")}`;

export function download(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const a = Object.assign(document.createElement("a"), { href: url, download: name });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

export const isIOS = () => /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
export const isStandalone = () => matchMedia("(display-mode: standalone)").matches || (navigator as any).standalone === true;
export const reducedMotion = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

export function isQuotaOrMemory(e: unknown) {
  const n = (e as any)?.name || "";
  const m = String((e as any)?.message || e);
  return n === "QuotaExceededError" || n === "NS_ERROR_DOM_QUOTA_REACHED" || /out of memory|allocation|quota/i.test(m) || e instanceof RangeError;
}

// iPads and phones only open the on-screen keyboard when a text field gets focus during the tap itself.
// Our text box appears a moment later, so first focus a hidden field inside the tap; when the real box
// takes focus the keyboard simply stays open.
let keyboardProxy: HTMLTextAreaElement | null = null;
export function primeKeyboard() {
  if (!matchMedia("(pointer: coarse)").matches) return;
  if (!keyboardProxy) {
    keyboardProxy = document.createElement("textarea");
    keyboardProxy.setAttribute("aria-hidden", "true");
    keyboardProxy.tabIndex = -1;
    Object.assign(keyboardProxy.style, { position: "fixed", top: "30%", left: "0", width: "1px", height: "1px", opacity: "0", fontSize: "16px", border: "0", padding: "0", pointerEvents: "none" });
    document.body.appendChild(keyboardProxy);
  }
  keyboardProxy.focus({ preventScroll: true });
  // it only holds the keyboard until the real text field takes over; if nothing does, let it go
  const k = keyboardProxy;
  setTimeout(() => { if (document.activeElement === k) k.blur(); }, 1500);
}
export const isKeyboardProxy = (el: Element | null) => !!el && el === keyboardProxy;
