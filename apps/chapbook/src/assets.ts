// Media in: images are always decoded, downscaled and re-encoded to WebP (originals are never
// stored, EXIF is gone with the re-encode). Media out: object URLs, cached per asset and released
// when the book closes or the app is hidden.
import { getAsset, putAsset } from "./db";
import type { Asset } from "./types";
import { isQuotaOrMemory, uid } from "./util";

export const MAX_IMAGE_SOURCE = 25 * 1024 * 1024;
export const MAX_EDGE = 1600;

export class TooLargeError extends Error { constructor() { super("too large"); this.name = "TooLargeError"; } }
export class MemoryError extends Error { constructor(cause: unknown) { super(String(cause)); this.name = "MemoryError"; } }

async function hasAlpha(bmp: ImageBitmap) {
  const s = 64;
  const c = new OffscreenCanvas(s, s);
  const x = c.getContext("2d", { willReadFrequently: true })!;
  x.drawImage(bmp, 0, 0, s, s);
  const d = x.getImageData(0, 0, s, s).data;
  for (let i = 3; i < d.length; i += 4) if (d[i] < 250) return true;
  return false;
}

async function encodeWebP(canvas: OffscreenCanvas | HTMLCanvasElement, lossless: boolean): Promise<Blob> {
  // lossless WebP: quality 1 is the best the canvas API offers; browsers without WebP encoding (old Safari) fall back to PNG/JPEG
  const q = lossless ? 1 : 0.82;
  const blob = canvas instanceof OffscreenCanvas
    ? await canvas.convertToBlob({ type: "image/webp", quality: q })
    : await new Promise<Blob>((res, rej) => canvas.toBlob((b) => (b ? res(b) : rej(new Error("encode"))), "image/webp", q));
  if (blob.type === "image/webp") return blob;
  const type = lossless ? "image/png" : "image/jpeg";
  return canvas instanceof OffscreenCanvas
    ? canvas.convertToBlob({ type, quality: 0.85 })
    : new Promise<Blob>((res, rej) => canvas.toBlob((b) => (b ? res(b) : rej(new Error("encode"))), type, 0.85));
}

async function captureDate(file: Blob): Promise<number | undefined> {
  // read only DateTimeOriginal from the EXIF block (everything else is dropped)
  try {
    const head = new Uint8Array(await file.slice(0, 128 * 1024).arrayBuffer());
    const s = new TextDecoder("latin1").decode(head);
    const m = s.match(/(\d{4}):(\d{2}):(\d{2}) (\d{2}):(\d{2}):(\d{2})/);
    if (!m) return undefined;
    const t = Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6]);
    return Number.isFinite(t) && +m[1] > 1990 ? t : undefined;
  } catch { return undefined; }
}

export interface ImageResult { asset: Asset; before: number; after: number }

export async function importImage(file: Blob, bookId: string, altText = ""): Promise<ImageResult> {
  if (file.size > MAX_IMAGE_SOURCE) throw new TooLargeError();
  try {
    const bmp = await createImageBitmap(file, { imageOrientation: "from-image" } as ImageBitmapOptions);
    const scale = Math.min(1, MAX_EDGE / Math.max(bmp.width, bmp.height));
    const w = Math.max(1, Math.round(bmp.width * scale)), h = Math.max(1, Math.round(bmp.height * scale));
    const alpha = /png|gif|webp|svg/.test(file.type) && (await hasAlpha(bmp));
    const lossless = file.type === "image/png" || alpha;
    const canvas = typeof OffscreenCanvas !== "undefined" ? new OffscreenCanvas(w, h) : Object.assign(document.createElement("canvas"), { width: w, height: h });
    const ctx = (canvas as any).getContext("2d") as CanvasRenderingContext2D;
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(bmp, 0, 0, w, h);
    bmp.close();
    const blob = await encodeWebP(canvas, lossless);
    (canvas as any).width = (canvas as any).height = 0;
    const asset: Asset = {
      id: uid(), bookId, kind: "image", blob, mime: blob.type, altText, bytes: blob.size, w, h, durationMs: 0,
      capturedAt: /jpe?g|heic|heif/.test(file.type) ? await captureDate(file) : undefined,
    };
    await putAsset(asset);
    return { asset, before: file.size, after: blob.size };
  } catch (e) {
    if (e instanceof TooLargeError) throw e;
    if (isQuotaOrMemory(e)) throw new MemoryError(e);
    throw e;
  }
}

// ---- object URL cache -----------------------------------------------------------------
const urls = new Map<string, string>();
const pending = new Map<string, Promise<string | null>>();
const meta = new Map<string, Asset>();
let generation = 0;
const listeners = new Set<() => void>();
export const onAssetsReleased = (f: () => void) => { listeners.add(f); return () => listeners.delete(f); };
export const assetGeneration = () => generation;

export async function assetUrl(id: string): Promise<string | null> {
  const hit = urls.get(id);
  if (hit) return hit;
  if (!pending.has(id)) {
    pending.set(id, (async () => {
      const a = await getAsset(id);
      if (!a) return null;
      meta.set(id, { ...a, blob: undefined as unknown as Blob });
      const u = URL.createObjectURL(a.blob);
      urls.set(id, u);
      return u;
    })().finally(() => pending.delete(id)));
  }
  return pending.get(id)!;
}
export const cachedAssetMeta = (id: string) => meta.get(id);
export function rememberAsset(a: Asset) { meta.set(a.id, { ...a, blob: undefined as unknown as Blob }); }

// Drop every decoded/object URL. Components re-request on the next render.
export function releaseAssets() {
  for (const u of urls.values()) URL.revokeObjectURL(u);
  urls.clear();
  generation++;
  listeners.forEach((f) => f());
}
