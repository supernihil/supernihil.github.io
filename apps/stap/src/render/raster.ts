// Text, speech bubbles and shapes, drawn with Canvas 2D at the size they will appear, then used as textures.
import nunito from "@fontsource/nunito/files/nunito-latin-800-normal.woff2?url";
import bangers from "@fontsource/bangers/files/bangers-latin-400-normal.woff2?url";
import hand from "@fontsource/patrick-hand/files/patrick-hand-latin-400-normal.woff2?url";

export const FONT_CSS: Record<string, string> = {
  round: '"Nunito", ui-rounded, system-ui, sans-serif',
  hand: '"Patrick Hand", "Comic Sans MS", cursive',
  comic: '"Bangers", Impact, sans-serif',
  mono: 'ui-monospace, "Courier New", monospace',
};
const WEIGHT: Record<string, string> = { round: "800", hand: "400", comic: "400", mono: "700" };

let fontsReady: Promise<void> | null = null;
/** load the bundled fonts into this context (window or worker) */
export function loadFonts(): Promise<void> {
  if (fontsReady) return fontsReady;
  const set: any = (self as any).fonts || (globalThis as any).document?.fonts;
  if (!set || typeof FontFace === "undefined") return (fontsReady = Promise.resolve());
  const faces = [new FontFace("Nunito", `url(${nunito})`, { weight: "800" }), new FontFace("Bangers", `url(${bangers})`), new FontFace("Patrick Hand", `url(${hand})`)];
  return (fontsReady = Promise.all(faces.map((f) => f.load().then((x) => set.add(x)).catch(() => {}))).then(() => {}));
}

type Ctx = OffscreenCanvasRenderingContext2D;

/** outline of a shape filling w×h at 0,0 (speech bubbles leave room for their tail at the bottom) */
export function shapePath(shape: string, w: number, h: number): Path2D {
  const p = new Path2D();
  switch (shape) {
    case "ellipse": p.ellipse(w / 2, h / 2, w / 2, h / 2, 0, 0, Math.PI * 2); break;
    case "star": {
      const n = 5, cx = w / 2, cy = h / 2;
      for (let i = 0; i < n * 2; i++) {
        const r = i % 2 ? 0.45 : 1, a = (i / (n * 2)) * Math.PI * 2 - Math.PI / 2;
        const x = cx + Math.cos(a) * (w / 2) * r, y = cy + Math.sin(a) * (h / 2) * r;
        i ? p.lineTo(x, y) : p.moveTo(x, y);
      }
      p.closePath();
      break;
    }
    case "heart":
      p.moveTo(w / 2, h * 0.95);
      p.bezierCurveTo(-w * 0.15, h * 0.5, w * 0.15, -h * 0.15, w / 2, h * 0.25);
      p.bezierCurveTo(w * 0.85, -h * 0.15, w * 1.15, h * 0.5, w / 2, h * 0.95);
      break;
    case "speech": {
      const bh = h * 0.8, r = Math.min(w, bh) * 0.3;
      p.moveTo(r, 0); p.lineTo(w - r, 0); p.quadraticCurveTo(w, 0, w, r); p.lineTo(w, bh - r); p.quadraticCurveTo(w, bh, w - r, bh);
      p.lineTo(w * 0.42, bh); p.lineTo(w * 0.2, h); p.lineTo(w * 0.28, bh);
      p.lineTo(r, bh); p.quadraticCurveTo(0, bh, 0, bh - r); p.lineTo(0, r); p.quadraticCurveTo(0, 0, r, 0);
      break;
    }
    case "thought": {
      const bh = h * 0.8, n = 9;
      for (let i = 0; i < n; i++) {
        const a = (i / n) * Math.PI * 2;
        p.moveTo(w / 2 + Math.cos(a) * w * 0.36 + w * 0.13, bh / 2 + Math.sin(a) * bh * 0.34);
        p.ellipse(w / 2 + Math.cos(a) * w * 0.36, bh / 2 + Math.sin(a) * bh * 0.34, w * 0.13, bh * 0.16, 0, 0, Math.PI * 2);
      }
      p.ellipse(w / 2, bh / 2, w * 0.38, bh * 0.36, 0, 0, Math.PI * 2);
      p.moveTo(w * 0.3, h * 0.92); p.ellipse(w * 0.27, h * 0.9, w * 0.05, h * 0.04, 0, 0, Math.PI * 2);
      p.moveTo(w * 0.22, h * 0.99); p.ellipse(w * 0.2, h * 0.98, w * 0.025, h * 0.02, 0, 0, Math.PI * 2);
      break;
    }
    case "shout": {
      const n = 14, cx = w / 2, cy = h / 2;
      for (let i = 0; i < n * 2; i++) {
        const r = i % 2 ? 0.72 : 1, a = (i / (n * 2)) * Math.PI * 2;
        const x = cx + Math.cos(a) * (w / 2) * r, y = cy + Math.sin(a) * (h / 2) * r;
        i ? p.lineTo(x, y) : p.moveTo(x, y);
      }
      p.closePath();
      break;
    }
    default: p.roundRect(0, 0, w, h, Math.min(w, h) * 0.08);
  }
  return p;
}

const PAD = 4;

/** draw a shape at `scale` output px per project px */
export function rasterShape(s: { shape: string; w: number; h: number; fill: string; stroke?: string }, scale: number): OffscreenCanvas {
  const lw = s.stroke ? Math.max(1, 6 * scale) : 0;
  const w = Math.max(1, Math.ceil(s.w * scale)), h = Math.max(1, Math.ceil(s.h * scale));
  const c = new OffscreenCanvas(w + lw * 2 + PAD * 2, h + lw * 2 + PAD * 2);
  const g = c.getContext("2d")!;
  g.translate(lw + PAD, lw + PAD);
  const path = shapePath(s.shape, w, h);
  g.fillStyle = s.fill;
  g.fill(path, "nonzero");
  if (s.stroke) { g.lineJoin = "round"; g.lineWidth = lw; g.strokeStyle = s.stroke; g.stroke(path); }
  return c;
}

/** draw text (optionally inside a bubble) at `scale` output px per project px */
export function rasterText(s: { text: string; font: string; size: number; color: string; outline?: string; box?: string; fill?: string }, scale: number): OffscreenCanvas {
  const px = Math.max(4, s.size * scale);
  const font = `${WEIGHT[s.font] || "700"} ${px}px ${FONT_CSS[s.font] || FONT_CSS.round}`;
  const probe = new OffscreenCanvas(4, 4).getContext("2d")!;
  probe.font = font;
  const lines = (s.text || " ").split("\n");
  const lh = px * 1.15;
  const tw = Math.max(...lines.map((l) => probe.measureText(l || " ").width));
  const th = lh * lines.length;
  const ow = s.outline ? Math.max(2, px * 0.12) : 0;
  // a bubble wraps the text with padding, and its tail takes the bottom 20%
  const box = s.box;
  const bw = box ? tw + px * 1.6 : tw + ow * 2;
  const bh = box ? (th + px * 1.2) / (box === "speech" || box === "thought" ? 0.8 : 1) : th + ow * 2;
  const bs = box ? Math.max(2, px * 0.08) : 0;
  const c = new OffscreenCanvas(Math.ceil(bw + bs * 2 + PAD * 2), Math.ceil(bh + bs * 2 + PAD * 2));
  const g: Ctx = c.getContext("2d")!;
  g.translate(bs + PAD, bs + PAD);
  if (box) {
    const path = shapePath(box, bw, bh);
    g.fillStyle = s.fill || "#ffffff";
    g.fill(path);
    g.lineJoin = "round";
    g.lineWidth = bs;
    g.strokeStyle = "#1d1b2f";
    g.stroke(path);
  }
  g.font = font;
  g.textAlign = "center";
  g.textBaseline = "middle";
  const textH = box === "speech" || box === "thought" ? bh * 0.8 : bh;
  const y0 = textH / 2 - th / 2 + lh / 2;
  lines.forEach((l, i) => {
    const y = y0 + i * lh;
    if (s.outline) { g.lineJoin = "round"; g.lineWidth = ow * 2; g.strokeStyle = s.outline; g.strokeText(l, bw / 2, y); }
    g.fillStyle = s.color;
    g.fillText(l, bw / 2, y);
  });
  return c;
}
