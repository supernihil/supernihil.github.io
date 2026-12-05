// The preview worker: owns the on-screen canvas (transferred), the compositor and the matte pool.
import { serve } from "../lib/rpc";
import { resolveFrame, duration, PREVIEW_LONG, type ResolveOpts } from "../model/resolve";
import type { Project } from "../model/types";
import { MattePool, Renderer, originalOf } from "./renderer";
import { force2d } from "./compositor";
import { medianStack, type Img } from "../matte/core";
import { readFile, writeFile } from "../storage/opfs-core";

let r: Renderer | null = null;
let pool: MattePool | null = null;
let liveBusy = false;
let lastLiveMatte = 0;
const post = (m: any) => (self as any).postMessage(m);

async function decode(path: string): Promise<Img> {
  // a proxy is written just after its original: right after the shutter it can be missing or half
  // written, so fall back to the original
  let bmp: ImageBitmap | null = null;
  for (const p of [path, ...originalOf(path)]) {
    const f = await readFile(p);
    if (f?.size) bmp = await createImageBitmap(f).catch(() => null);
    if (bmp) break;
  }
  if (!bmp) throw new Error(`missing ${path}`);
  const c = new OffscreenCanvas(bmp.width, bmp.height);
  const g = c.getContext("2d", { willReadFrequently: true })!;
  g.drawImage(bmp, 0, 0);
  bmp.close();
  return { data: g.getImageData(0, 0, c.width, c.height).data, w: c.width, h: c.height };
}

const handlers = {
  init(canvas: OffscreenCanvas, poolSize: number, only2d = false) {
    force2d(only2d);
    pool = new MattePool(poolSize);
    pool.onModelProgress = (p) => post({ event: "model", p });
    r = new Renderer(canvas, pool);
    r.onMatte = (key, ms) => post({ event: "matte", key, ms });
    return { float: r.gl.float, kind: r.gl.kind };
  },
  setProject(p: Project) { r!.setProject(p); return true; },
  /**
   * A new live camera picture. With `matte`, also cut it out — at most 15 times a second, and never queued:
   * if the last one is still running this picture just shows with the previous matte.
   */
  live(bmp: ImageBitmap, matte: boolean) {
    const p = r!.project;
    if (matte && p && !liveBusy && performance.now() - lastLiveMatte > 1000 / 15) {
      const nodes = resolveFrame(p, 0, { width: 16, height: 9, quality: "preview", live: true });
      const ref = nodes.find((n) => n.source.kind === "live")?.matte;
      if (ref) {
        liveBusy = true;
        lastLiveMatte = performance.now();
        const k = Math.min(1, PREVIEW_LONG / Math.max(bmp.width, bmp.height));
        const w = Math.round(bmp.width * k), h = Math.round(bmp.height * k);
        createImageBitmap(bmp).then((copy) => pool!.live(ref, copy, w, h))
          .then((m) => r!.setLiveMatte(m.alpha, m.w, m.h))
          .catch(() => {})
          .finally(() => { liveBusy = false; });
      }
    }
    if (!matte) r!.setLiveMatte(null, 0, 0);
    r!.setLive(bmp);
    return true;
  },
  async render(t: number, opts: ResolveOpts) {
    const t0 = performance.now();
    await r!.render(t, opts, "preview");
    return { ms: performance.now() - t0, duration: r!.project ? duration(r!.project) : 0 };
  },
  /** compute preview mattes for frames ahead of time, so playback does not wait */
  async warmMattes(from: number, to: number, opts: ResolveOpts) {
    const p = r!.project;
    if (!p) return 0;
    let n = 0;
    for (let t = from; t < to; t++) {
      for (const node of resolveFrame(p, t, opts)) if (node.matte && node.matte.frameId !== "live") { await r!.matte(node.matte, 1); n++; }
    }
    return n;
  },
  decide(file: string, hasPlate: boolean, tol: number, soft: number) { return pool!.decide(file, hasPlate, tol, soft); },
  warmModel(model: "fast" | "best") { return pool!.warm(model); },
  /** per-pixel median of the given plates, written as a JPEG to `out` */
  async median(files: string[], out: string) {
    const imgs = await Promise.all(files.map(decode));
    const { w, h } = imgs[0];
    const same = imgs.filter((i) => i.w === w && i.h === h);
    const data = medianStack(same);
    const c = new OffscreenCanvas(w, h);
    c.getContext("2d")!.putImageData(new ImageData(new Uint8ClampedArray(data.buffer as ArrayBuffer), w, h), 0, 0);
    await writeFile(out, await c.convertToBlob({ type: "image/jpeg", quality: 0.95 }));
    return { w, h };
  },
};
export type RenderHandlers = typeof handlers;
serve(handlers);
