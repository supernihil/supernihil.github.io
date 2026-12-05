import { getStroke } from "perfect-freehand";
import type { Stroke } from "./types";

// pressure-aware outline of a stroke as SVG path data
export function strokePath(s: Stroke): string {
  const real = s.points.some((p) => p[2] > 0 && p[2] !== 0.5);
  const outline = getStroke(s.points, { size: s.size, thinning: real ? 0.6 : 0.35, smoothing: 0.55, streamline: 0.4, simulatePressure: !real, last: true });
  if (!outline.length) return "";
  const d = outline.reduce((acc, [x0, y0], i, arr) => {
    const [x1, y1] = arr[(i + 1) % arr.length];
    acc.push(x0.toFixed(1), y0.toFixed(1), ((x0 + x1) / 2).toFixed(1), ((y0 + y1) / 2).toFixed(1));
    return acc;
  }, ["M", ...outline[0].map((n) => n.toFixed(1)), "Q"] as string[]);
  return d.join(" ") + " Z";
}

// dotted lines are drawn as an even line with gaps instead of a pressure outline
export function strokeLine(s: Stroke): string {
  return s.points.map(([x, y], i) => `${i ? "L" : "M"}${x.toFixed(1)} ${y.toFixed(1)}`).join(" ");
}
export const dashArray = (s: Stroke) => `${(s.size * 0.9).toFixed(1)} ${(s.size * 2).toFixed(1)}`;

export function strokesBounds(strokes: Stroke[]) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const s of strokes) for (const [x, y] of s.points) {
    const r = s.size / 2 + 2;
    x0 = Math.min(x0, x - r); y0 = Math.min(y0, y - r); x1 = Math.max(x1, x + r); y1 = Math.max(y1, y + r);
  }
  return { x: x0, y: y0, w: Math.max(4, x1 - x0), h: Math.max(4, y1 - y0) };
}

// distance from point to segment
function distSeg(px: number, py: number, ax: number, ay: number, bx: number, by: number) {
  const dx = bx - ax, dy = by - ay, l = dx * dx + dy * dy;
  const t = l ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / l)) : 0;
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}

export function strokeHit(s: Stroke, x: number, y: number, r: number) {
  const p = s.points;
  if (p.length === 1) return Math.hypot(p[0][0] - x, p[0][1] - y) < r + s.size / 2;
  for (let i = 1; i < p.length; i++) if (distSeg(x, y, p[i - 1][0], p[i - 1][1], p[i][0], p[i][1]) < r + s.size / 2) return true;
  return false;
}
