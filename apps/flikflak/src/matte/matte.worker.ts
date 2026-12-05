// A matte worker. Several run as a pool; machine-learning jobs all go to worker 0 so the model loads once.
// Reads pictures straight from OPFS, computes the alpha, stores it in the matte cache, returns it.
import { serve, withTransfer } from "../lib/rpc";
import { readFile, writeFile } from "../storage/opfs-core";
import type { MatteRef } from "../model/resolve";
import { chromaAlpha, plateAlpha, refine, temporalEma, type Img } from "./core";
import { decide } from "./auto";
import { mlAlpha, backend } from "./ml";

async function decode(src: Blob | ImageBitmap, w?: number, h?: number): Promise<Img> {
  const bmp = src instanceof ImageBitmap ? src : await createImageBitmap(src);
  const W = w || bmp.width, H = h || bmp.height;
  const c = new OffscreenCanvas(W, H);
  const g = c.getContext("2d", { willReadFrequently: true })!;
  g.drawImage(bmp, 0, 0, W, H);
  if (!(src instanceof ImageBitmap)) bmp.close();
  const d = g.getImageData(0, 0, W, H);
  return { data: d.data, w: W, h: H };
}

const pics = new Map<string, Img>(); // decoded plates, reused across frames
async function picture(path: string, w?: number, h?: number): Promise<Img> {
  const k = `${path}@${w}x${h}`;
  const hit = pics.get(k);
  if (hit) return hit;
  const f = await readFile(path);
  if (!f) throw new Error(`missing ${path}`);
  const img = await decode(f, w, h);
  if (pics.size > 4) pics.delete(pics.keys().next().value!);
  pics.set(k, img);
  return img;
}

let prev: { img: Img; alpha: Float32Array } | null = null; // last ML result, for temporal smoothing

async function compute(ref: MatteRef, img: Img, iterations: number, onProgress?: (p: number) => void) {
  const q = ref.params;
  let a: Float32Array;
  if (ref.source === "chroma") a = chromaAlpha(img, q.keyColor, q.tolerance, q.softness);
  else if (ref.source === "plate") a = plateAlpha(img, await picture(ref.plate!, img.w, img.h), q.plateThreshold, q.plateSoftness);
  else {
    a = await mlAlpha(img, q.model, onProgress);
    a = temporalEma(a, prev?.alpha || null, img, prev?.img || null);
    prev = { img, alpha: a };
  }
  return refine(a, img, q, iterations);
}

const encodeMatte = (alpha: Uint8Array, w: number, h: number) => {
  const buf = new ArrayBuffer(8 + alpha.length);
  const dv = new DataView(buf);
  dv.setUint32(0, w, true);
  dv.setUint32(4, h, true);
  new Uint8Array(buf, 8).set(alpha);
  return buf;
};

const handlers = {
  /** matte for a stored picture; cached in OPFS under cachePath */
  async matte(ref: MatteRef, cachePath: string | null, iterations = 1) {
    const f = await readFile(ref.file);
    if (!f) throw new Error(`missing ${ref.file}`);
    const img = await decode(f);
    const t0 = performance.now();
    const alpha = await compute(ref, img, iterations, (p) => (self as any).postMessage({ event: "model", p }));
    const ms = performance.now() - t0;
    if (cachePath) await writeFile(cachePath, encodeMatte(alpha, img.w, img.h)).catch(() => {});
    return withTransfer({ alpha, w: img.w, h: img.h, ms, backend }, [alpha.buffer]);
  },
  /** matte for the live camera picture (not cached) */
  async live(ref: MatteRef, bmp: ImageBitmap, w: number, h: number) {
    const img = await decode(bmp, w, h);
    bmp.close();
    const alpha = await compute(ref, img, 1);
    return withTransfer({ alpha, w, h }, [alpha.buffer]);
  },
  /** the auto-selection decision for a picture */
  async decide(file: string, hasPlate: boolean, tolerance: number, softness: number) {
    const f = await readFile(file);
    if (!f) throw new Error(`missing ${file}`);
    return decide(await decode(f, 320, Math.round(320 * 9 / 16)), hasPlate, tolerance, softness);
  },
  /** preload a model, reporting download progress as events */
  async warm(model: "fast" | "best") {
    const img: Img = { data: new Uint8ClampedArray(64 * 64 * 4), w: 64, h: 64 };
    await mlAlpha(img, model, (p) => (self as any).postMessage({ event: "model", p }));
    return backend;
  },
  resetTemporal() { prev = null; return true; },
};
export type MatteHandlers = typeof handlers;
serve(handlers);
