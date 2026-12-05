// The fallback compositor, on a plain 2D canvas. Used when WebGL2 is missing or does not draw correctly
// (blocklisted or buggy graphics drivers). Same interface and the same blend math as the WebGL one; it
// skips light wrap and is slower, but every machine with a browser can run it.
import type { RenderNode } from "../model/resolve";
import type { Blend } from "../model/types";
import { hexToRgba, keyChannel, type Drawer, type Prepared, type TexSource, type TexHandle } from "./gl";

type Ctx = OffscreenCanvasRenderingContext2D;
const OP: Record<Blend, GlobalCompositeOperation> = { normal: "source-over", over: "source-over", screen: "screen", multiply: "multiply", add: "lighter" };

const css = (hex: string) => {
  const [r, g, b, a] = hexToRgba(hex);
  return `rgba(${Math.round(r * 255)},${Math.round(g * 255)},${Math.round(b * 255)},${a})`;
};
const sizeOf = (s: any): [number, number] => ("displayWidth" in s ? [s.displayWidth, s.displayHeight] : [s.width, s.height]);

export class Compositor2D implements Drawer {
  readonly kind = "2d";
  float = false;
  private ctx: Ctx;
  private acc = new OffscreenCanvas(1, 1);
  private a: Ctx;
  private scratch = new OffscreenCanvas(1, 1);
  private s: Ctx;
  private checker: CanvasPattern | null = null;

  constructor(public canvas: OffscreenCanvas | HTMLCanvasElement) {
    const ctx = canvas.getContext("2d", { alpha: true }) as Ctx | null;
    if (!ctx) throw new Error("2D canvas is not available");
    this.ctx = ctx;
    this.a = this.acc.getContext("2d")!;
    this.s = this.scratch.getContext("2d", { willReadFrequently: true })!;
  }

  /** copy the picture: callers close their bitmaps and frames right after uploading */
  texture(src: TexSource, reuse?: TexHandle): TexHandle {
    const [w, h] = "raw" in src ? [src.w, src.h] : sizeOf(src);
    const c = reuse instanceof OffscreenCanvas && reuse.width === w && reuse.height === h ? reuse : new OffscreenCanvas(w, h);
    const g = c.getContext("2d")!;
    g.clearRect(0, 0, w, h);
    if ("raw" in src) g.putImageData(new ImageData(new Uint8ClampedArray(src.raw.buffer, src.raw.byteOffset, w * h * 4), w, h), 0, 0);
    else g.drawImage(src as CanvasImageSource, 0, 0, w, h);
    return c;
  }

  matteTexture(alpha: Uint8Array, w: number, h: number, reuse?: TexHandle): TexHandle {
    const c = reuse instanceof OffscreenCanvas && reuse.width === w && reuse.height === h ? reuse : new OffscreenCanvas(w, h);
    const img = new ImageData(w, h);
    for (let i = 0; i < w * h; i++) img.data[i * 4 + 3] = alpha[i];
    c.getContext("2d")!.putImageData(img, 0, 0);
    return c;
  }

  free() {}

  /** the source with its matte applied (and despill for a chroma key), in the scratch canvas */
  private masked(tex: OffscreenCanvas, matte: OffscreenCanvas, n: RenderNode) {
    const w = tex.width, h = tex.height, s = this.s;
    if (this.scratch.width !== w || this.scratch.height !== h) { this.scratch.width = w; this.scratch.height = h; }
    s.globalCompositeOperation = "copy";
    s.drawImage(tex, 0, 0);
    if (n.matte?.source === "chroma" && n.matte.params.despill > 0) {
      const ch = keyChannel(n.matte.params.keyColor), k = n.matte.params.despill;
      const o1 = ch === 0 ? 1 : 0, o2 = ch === 2 ? 1 : 2;
      const img = s.getImageData(0, 0, w, h), d = img.data;
      for (let i = 0; i < d.length; i += 4) {
        const v = d[i + ch], other = Math.max(d[i + o1], d[i + o2]);
        if (v > other) d[i + ch] = v - k * (v - other);
      }
      s.putImageData(img, 0, 0);
    }
    s.globalCompositeOperation = "destination-in";
    s.drawImage(matte, 0, 0, w, h);
    s.globalCompositeOperation = "source-over";
    return this.scratch;
  }

  draw(nodes: RenderNode[], prep: Prepared[], w: number, h: number, mode: "preview" | "export" | "alpha" = "preview") {
    if (this.canvas.width !== w || this.canvas.height !== h) { this.canvas.width = w; this.canvas.height = h; }
    if (this.acc.width !== w || this.acc.height !== h) { this.acc.width = w; this.acc.height = h; }
    const a = this.a;
    a.setTransform(1, 0, 0, 1, 0, 0);
    a.globalAlpha = 1;
    a.globalCompositeOperation = "source-over";
    a.clearRect(0, 0, w, h);
    nodes.forEach((n, i) => {
      const p = prep[i] || {};
      const s = n.source;
      if (s.kind !== "solid" && s.kind !== "gradient" && !p.tex) return;
      a.save();
      a.globalAlpha = Math.max(0, Math.min(1, n.opacity));
      a.globalCompositeOperation = OP[n.blend] ?? "source-over";
      if (n.clip) { const [x0, y0, x1, y1] = n.clip; a.beginPath(); a.rect(x0, y0, x1 - x0, y1 - y0); a.clip(); }
      if (s.kind === "solid") {
        a.fillStyle = css(s.color);
        a.fillRect(0, 0, w, h);
      } else if (s.kind === "gradient") {
        // the same ramp as the shader: k = 0.5 + dot(px/out − 0.5, dir) / (|dx| + |dy|)
        const ang = (s.angle * Math.PI) / 180, dx = Math.cos(ang), dy = Math.sin(ang);
        const D = Math.abs(dx) + Math.abs(dy);
        const gx = dx / (D * w), gy = dy / (D * h), g2 = gx * gx + gy * gy || 1;
        const ux = (0.5 * gx) / g2, uy = (0.5 * gy) / g2;
        const grad = a.createLinearGradient(w / 2 - ux, h / 2 - uy, w / 2 + ux, h / 2 + uy);
        grad.addColorStop(0, css(s.a));
        grad.addColorStop(1, css(s.b));
        a.fillStyle = grad;
        a.fillRect(0, 0, w, h);
      } else {
        const tex = p.tex as OffscreenCanvas;
        const sw = p.w || tex.width, sh = p.h || tex.height;
        const natural = "w" in s && typeof (s as any).w === "number" && s.kind !== "shape" ? (s as any).w : sw;
        const k = p.rasterised ? 1 : (n.scale * natural) / sw;
        const img = p.matte && n.matte ? this.masked(tex, p.matte as OffscreenCanvas, n) : tex;
        a.translate(n.cx, n.cy);
        a.rotate((n.rot * Math.PI) / 180);
        a.scale(n.flipX ? -k : k, k);
        a.imageSmoothingQuality = "high";
        a.drawImage(img, -sw / 2, -sh / 2, sw, sh);
      }
      a.restore();
    });
    const c = this.ctx;
    c.globalCompositeOperation = "copy";
    if (mode === "alpha") { c.drawImage(this.acc, 0, 0); c.globalCompositeOperation = "source-over"; return; }
    if (mode === "preview") {
      if (!this.checker) {
        const t = new OffscreenCanvas(32, 32), g = t.getContext("2d")!;
        g.fillStyle = "rgb(212,212,212)"; g.fillRect(0, 0, 32, 32);
        g.fillStyle = "rgb(242,242,242)"; g.fillRect(16, 0, 16, 16); g.fillRect(0, 16, 16, 16);
        this.checker = c.createPattern(t, "repeat");
      }
      c.fillStyle = this.checker!;
    } else c.fillStyle = "#000";
    c.fillRect(0, 0, w, h);
    c.globalCompositeOperation = "source-over";
    c.drawImage(this.acc, 0, 0);
  }

  read(): Uint8Array {
    const d = this.ctx.getImageData(0, 0, this.canvas.width, this.canvas.height).data;
    return new Uint8Array(d.buffer, d.byteOffset, d.length);
  }
}
