// SVG path data for shapes, shared by the editor (SVG) and the PDF rasteriser (Path2D),
// so a bubble looks the same on screen and on paper.
import type { BlockContent, ShapeKind } from "./types";

const f = (n: number) => Math.round(n * 10) / 10;

export function shapePath(kind: ShapeKind, w: number, h: number, c: BlockContent = {}, sw = 4, radius = 14): string {
  const i = sw / 2;
  switch (kind) {
    case "rect": {
      const r = Math.min(radius, (w - sw) / 2, (h - sw) / 2);
      return `M${f(i + r)},${f(i)} H${f(w - i - r)} A${r},${r} 0 0 1 ${f(w - i)},${f(i + r)} V${f(h - i - r)} A${r},${r} 0 0 1 ${f(w - i - r)},${f(h - i)} H${f(i + r)} A${r},${r} 0 0 1 ${f(i)},${f(h - i - r)} V${f(i + r)} A${r},${r} 0 0 1 ${f(i + r)},${f(i)} Z`;
    }
    case "ellipse": {
      const rx = w / 2 - i, ry = h / 2 - i;
      return `M${f(i)},${f(h / 2)} A${f(rx)},${f(ry)} 0 1 0 ${f(w - i)},${f(h / 2)} A${f(rx)},${f(ry)} 0 1 0 ${f(i)},${f(h / 2)} Z`;
    }
    case "line": return `M${f(i)},${f(h / 2)} L${f(w - i)},${f(h / 2)}`;
    case "arrow": {
      const head = Math.min(h * 0.45, Math.max(18, sw * 4)), y = h / 2;
      return `M${f(i)},${f(y)} L${f(w - i)},${f(y)} M${f(w - i - head)},${f(y - head * 0.6)} L${f(w - i)},${f(y)} L${f(w - i - head)},${f(y + head * 0.6)}`;
    }
    case "speech": {
      const bh = h * 0.78, r = Math.min(radius * 2, bh / 2 - i, w / 2 - i);
      const tip = c.tail ?? { x: 0.25, y: 1 };
      const tx = tip.x * w, ty = tip.y * h;
      const baseL = Math.min(Math.max(i + r, tx - w * 0.06), w - i - r - w * 0.12), baseR = baseL + w * 0.12;
      return `M${f(i + r)},${f(i)} H${f(w - i - r)} A${r},${r} 0 0 1 ${f(w - i)},${f(i + r)} V${f(bh - r)} A${r},${r} 0 0 1 ${f(w - i - r)},${f(bh)} H${f(baseR)} L${f(tx)},${f(ty)} L${f(baseL)},${f(bh)} H${f(i + r)} A${r},${r} 0 0 1 ${f(i)},${f(bh - r)} V${f(i + r)} A${r},${r} 0 0 1 ${f(i + r)},${f(i)} Z`;
    }
    case "thought": {
      const bh = h * 0.76, cx = w / 2, cy = bh / 2, rx = w / 2 - i - w * 0.05, ry = bh / 2 - i - bh * 0.06;
      const n = 11;
      let d = "";
      for (let k = 0; k <= n; k++) {
        const a = (k / n) * Math.PI * 2;
        const x = cx + rx * Math.cos(a), y = cy + ry * Math.sin(a);
        if (k === 0) d += `M${f(x)},${f(y)}`;
        else {
          const bump = Math.hypot(rx, ry) * 0.36;
          d += ` A${f(bump)},${f(bump * 0.8)} 0 0 1 ${f(x)},${f(y)}`;
        }
      }
      d += " Z";
      const tip = c.tail ?? { x: 0.22, y: 1 };
      const tx = tip.x * w, ty = tip.y * h, sx = cx + (tx - cx) * 0.35, sy = bh - i;
      for (const [t, r] of [[0.25, 0.07], [0.6, 0.05], [0.92, 0.032]] as const) {
        const x = sx + (tx - sx) * t, y = sy + (ty - sy) * t, rr = Math.max(3, Math.min(w, h) * r);
        d += ` M${f(x - rr)},${f(y)} A${f(rr)},${f(rr)} 0 1 0 ${f(x + rr)},${f(y)} A${f(rr)},${f(rr)} 0 1 0 ${f(x - rr)},${f(y)} Z`;
      }
      return d;
    }
    case "starburst": {
      const n = 14, cx = w / 2, cy = h / 2, ro = 1, ri = 0.68;
      let d = "";
      for (let k = 0; k < n * 2; k++) {
        const a = (k / (n * 2)) * Math.PI * 2 - Math.PI / 2;
        const r = (k % 2 ? ri : ro) * (k % 4 === 1 ? 0.95 : 1);
        const x = cx + (w / 2 - i) * r * Math.cos(a), y = cy + (h / 2 - i) * r * Math.sin(a);
        d += `${k ? " L" : "M"}${f(x)},${f(y)}`;
      }
      return d + " Z";
    }
  }
}

// Where the words go inside a shape (block-local box)
export function textBox(kind: ShapeKind, w: number, h: number) {
  switch (kind) {
    case "speech": return { x: w * 0.08, y: h * 0.06, w: w * 0.84, h: h * 0.66 };
    case "thought": return { x: w * 0.16, y: h * 0.12, w: w * 0.68, h: h * 0.52 };
    case "starburst": return { x: w * 0.22, y: h * 0.24, w: w * 0.56, h: h * 0.52 };
    case "ellipse": return { x: w * 0.15, y: h * 0.15, w: w * 0.7, h: h * 0.7 };
    default: return { x: w * 0.06, y: h * 0.06, w: w * 0.88, h: h * 0.88 };
  }
}

export const isOpenShape = (k: ShapeKind) => k === "line" || k === "arrow";

// A hand-drawn rectangle for the "rough" panel border: deterministic wobble from the panel id.
export function roughRect(x: number, y: number, w: number, h: number, seed: string, amp = 2.2) {
  let s = 0;
  for (const ch of seed) s = (s * 31 + ch.charCodeAt(0)) >>> 0;
  const rnd = () => { s = (s * 1664525 + 1013904223) >>> 0; return (s / 0xffffffff - 0.5) * 2 * amp; };
  const pts: [number, number][] = [];
  const edge = (x0: number, y0: number, x1: number, y1: number) => {
    const n = Math.max(2, Math.round(Math.hypot(x1 - x0, y1 - y0) / 40));
    for (let k = 0; k < n; k++) pts.push([x0 + ((x1 - x0) * k) / n + rnd(), y0 + ((y1 - y0) * k) / n + rnd()]);
  };
  edge(x, y, x + w, y); edge(x + w, y, x + w, y + h); edge(x + w, y + h, x, y + h); edge(x, y + h, x, y);
  return pts.map(([a, b], k) => `${k ? "L" : "M"}${f(a)},${f(b)}`).join(" ") + " Z";
}
