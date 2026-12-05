export const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));
export function fmtBytes(n: number) {
  const u = ["B", "KB", "MB", "GB"];
  let i = 0;
  while (n >= 1024 && i < u.length - 1) { n /= 1024; i++; }
  return `${n < 10 && i ? n.toFixed(1) : Math.round(n)} ${u[i]}`;
}
export function fmtTime(sec: number) {
  if (!Number.isFinite(sec) || sec < 0) return "–";
  const m = Math.floor(sec / 60), s = Math.round(sec % 60);
  return m ? `${m}:${String(s).padStart(2, "0")}` : `${s}s`;
}
export function download(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const a = Object.assign(document.createElement("a"), { href: url, download: name });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
}
export function slug(s: string) {
  const map: Record<string, string> = { æ: "ae", ø: "oe", å: "aa" };
  return (s || "film").toLowerCase().replace(/[æøå]/g, (c) => map[c]).normalize("NFKD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "film";
}
export const isIOS = () => /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
export const isStandalone = () => matchMedia("(display-mode: standalone)").matches || (navigator as any).standalone === true;
/** share a file with the system share sheet where it can, download it otherwise */
export async function shareOrDownload(file: File) {
  const nav: any = navigator;
  if (nav.canShare?.({ files: [file] })) {
    try { await nav.share({ files: [file], title: file.name }); return "shared"; } catch (e: any) { if (e?.name === "AbortError") return "cancelled"; console.warn("[flikflak] share failed, downloading instead:", e); }
  }
  download(file, file.name);
  return "downloaded";
}
