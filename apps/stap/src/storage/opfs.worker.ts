// The storage worker. All binary writes go through here so the UI thread never blocks on disk.
// Writes use sync access handles (fast, and atomic per call: truncate, write, flush, close).
import { serve, withTransfer } from "../lib/rpc";
import { list, readFile, remove, writeFile as write } from "./opfs-core";

/** scale a bitmap so it fits inside maxW×maxH */
function fit(w: number, h: number, maxW: number, maxH: number) {
  const s = Math.min(1, maxW / w, maxH / h);
  return { w: Math.max(1, Math.round(w * s)), h: Math.max(1, Math.round(h * s)) };
}

async function encode(bmp: ImageBitmap, w: number, h: number, quality: number, type = "image/jpeg") {
  const c = new OffscreenCanvas(w, h);
  const g = c.getContext("2d")!;
  g.imageSmoothingQuality = "high";
  g.drawImage(bmp, 0, 0, w, h);
  return c.convertToBlob({ type, quality });
}

const handlers = {
  write,
  async read(path: string) {
    const f = await readFile(path);
    if (!f) return null;
    const b = await f.arrayBuffer();
    return withTransfer(b, [b]);
  },
  list,
  remove,
  /**
   * Store a camera still: the full-resolution JPEG original (q 0.92), a 480p edit proxy and a small thumbnail.
   * The original is written first; it is the only thing that matters if the tab dies right after.
   */
  async still(bmp: ImageBitmap, paths: { file: string; proxy: string; thumb: string }, quality = 0.92) {
    const t0 = performance.now();
    const p = fit(bmp.width, bmp.height, 854, 480);
    const th = fit(bmp.width, bmp.height, 192, 192);
    // Only the original is on the shutter's critical path. The proxy and thumbnail are encoded after it (so
    // they do not compete with it for the CPU) and land a moment later; the renderer falls back to the
    // original and thumbnails retry until then.
    const full = await encode(bmp, bmp.width, bmp.height, quality);
    await write(paths.file, full);
    const t1 = performance.now();
    const w = bmp.width, h = bmp.height;
    (async () => {
      const proxy = await encode(bmp, p.w, p.h, 0.85);
      const thumb = await encode(bmp, th.w, th.h, 0.8);
      bmp.close();
      await write(paths.proxy, proxy);
      await write(paths.thumb, thumb);
    })().catch((e) => console.error(e));
    return { w, h, bytes: full.size, encodeMs: t1 - t0 };
  },
  /** encode a picture and throw it away, so the first real shot does not pay for starting the encoder */
  async warm(bmp: ImageBitmap) {
    await encode(bmp, bmp.width, bmp.height, 0.92);
    bmp.close();
    return true;
  },
  /** make the 480p proxy and thumbnail of an existing original (after an import, or if they were lost) */
  async derive(src: string, paths: { proxy: string; thumb: string }) {
    const f = await readFile(src);
    if (!f) throw new Error(`missing ${src}`);
    const bmp = await createImageBitmap(f);
    const p = fit(bmp.width, bmp.height, 854, 480);
    await write(paths.proxy, await encode(bmp, p.w, p.h, 0.85));
    const th = fit(bmp.width, bmp.height, 192, 192);
    await write(paths.thumb, await encode(bmp, th.w, th.h, 0.8));
    bmp.close();
    return true;
  },
};
export type StorageHandlers = typeof handlers;
serve(handlers);
