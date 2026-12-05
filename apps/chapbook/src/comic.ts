// Comic panels: rectangles on the unit square. Gutter and outer margin are applied when laid out,
// so a gutter change never moves the panel structure.
import type { Panel } from "./types";
import { uid } from "./util";

export type GridPreset = "1" | "2h" | "2v" | "3" | "4" | "5" | "6" | "9";
export const GRID_PRESETS: GridPreset[] = ["1", "2h", "2v", "3", "4", "5", "6", "9"];

const P = (x: number, y: number, w: number, h: number): Panel => ({ id: uid(), x, y, w, h });

export function presetPanels(p: GridPreset): Panel[] {
  switch (p) {
    case "1": return [P(0, 0, 1, 1)];
    case "2h": return [P(0, 0, 1, 0.5), P(0, 0.5, 1, 0.5)];               // two stacked rows
    case "2v": return [P(0, 0, 0.5, 1), P(0.5, 0, 0.5, 1)];               // two columns
    case "3": return [P(0, 0, 1, 1 / 3), P(0, 1 / 3, 1, 1 / 3), P(0, 2 / 3, 1, 1 / 3)];
    case "4": return [P(0, 0, 0.5, 0.5), P(0.5, 0, 0.5, 0.5), P(0, 0.5, 0.5, 0.5), P(0.5, 0.5, 0.5, 0.5)];
    case "5": return [P(0, 0, 0.5, 0.4), P(0.5, 0, 0.5, 0.4), P(0, 0.4, 1, 0.3), P(0, 0.7, 0.5, 0.3), P(0.5, 0.7, 0.5, 0.3)];
    case "6": return [0, 1, 2].flatMap((r) => [P(0, r / 3, 0.5, 1 / 3), P(0.5, r / 3, 0.5, 1 / 3)]);
    case "9": return [0, 1, 2].flatMap((r) => [0, 1, 2].map((c) => P(c / 3, r / 3, 1 / 3, 1 / 3)));
  }
}

const EPS = 1e-6;
const near = (a: number, b: number) => Math.abs(a - b) < 1e-4;

export function margin(gutter: number) { return Math.max(14, gutter); }

// page-unit rectangle for a panel
export function panelRect(p: Panel, W: number, H: number, gutter: number) {
  const m = margin(gutter), iw = W - 2 * m, ih = H - 2 * m, g = gutter / 2;
  const x0 = m + p.x * iw + (p.x > EPS ? g : 0);
  const y0 = m + p.y * ih + (p.y > EPS ? g : 0);
  const x1 = m + (p.x + p.w) * iw - (p.x + p.w < 1 - EPS ? g : 0);
  const y1 = m + (p.y + p.h) * ih - (p.y + p.h < 1 - EPS ? g : 0);
  return { x: x0, y: y0, w: Math.max(4, x1 - x0), h: Math.max(4, y1 - y0) };
}

export function panelAt(panels: Panel[], W: number, H: number, gutter: number, x: number, y: number) {
  for (const p of panels) {
    const r = panelRect(p, W, H, gutter);
    if (x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h) return p;
  }
  return null;
}

export function splitPanel(panels: Panel[], id: string, dir: "h" | "v"): Panel[] {
  return panels.flatMap((p) => {
    if (p.id !== id) return [p];
    return dir === "h"
      ? [{ ...p, h: p.h / 2 }, { id: uid(), x: p.x, y: p.y + p.h / 2, w: p.w, h: p.h / 2 }]
      : [{ ...p, w: p.w / 2 }, { id: uid(), x: p.x + p.w / 2, y: p.y, w: p.w / 2, h: p.h }];
  });
}

// Delete a panel; neighbours on one side that exactly cover the shared edge absorb its space.
export function deletePanel(panels: Panel[], id: string): Panel[] | null {
  const p = panels.find((q) => q.id === id);
  if (!p || panels.length < 2) return null;
  const rest = panels.filter((q) => q.id !== id);
  const tries: [(q: Panel) => boolean, (q: Panel) => Panel, "x" | "y"][] = [
    [(q) => near(q.x + q.w, p.x) && q.y >= p.y - EPS && q.y + q.h <= p.y + p.h + EPS, (q) => ({ ...q, w: q.w + p.w }), "y"],
    [(q) => near(q.x, p.x + p.w) && q.y >= p.y - EPS && q.y + q.h <= p.y + p.h + EPS, (q) => ({ ...q, x: p.x, w: q.w + p.w }), "y"],
    [(q) => near(q.y + q.h, p.y) && q.x >= p.x - EPS && q.x + q.w <= p.x + p.w + EPS, (q) => ({ ...q, h: q.h + p.h }), "x"],
    [(q) => near(q.y, p.y + p.h) && q.x >= p.x - EPS && q.x + q.w <= p.x + p.w + EPS, (q) => ({ ...q, y: p.y, h: q.h + p.h }), "x"],
  ];
  for (const [match, grow, axis] of tries) {
    const ns = rest.filter(match);
    const span = ns.reduce((a, q) => a + (axis === "y" ? q.h : q.w), 0);
    if (ns.length && near(span, axis === "y" ? p.h : p.w)) return rest.map((q) => (ns.includes(q) ? grow(q) : q));
  }
  return null;
}

// Shared edges between panels, for gutter dragging. An edge is a line on the unit square that
// at least one panel ends on and another starts on.
export interface Edge { axis: "x" | "y"; at: number; from: number; to: number }
export function sharedEdges(panels: Panel[]): Edge[] {
  const out: Edge[] = [];
  for (const axis of ["x", "y"] as const) {
    const vals = new Set<number>();
    for (const p of panels) { const e = axis === "x" ? p.x + p.w : p.y + p.h; if (e < 1 - EPS) vals.add(Math.round(e * 1e4) / 1e4); }
    for (const v of vals) {
      const before = panels.filter((p) => near(axis === "x" ? p.x + p.w : p.y + p.h, v));
      const after = panels.filter((p) => near(axis === "x" ? p.x : p.y, v));
      if (!before.length || !after.length) continue;
      const all = [...before, ...after];
      const from = Math.min(...all.map((p) => (axis === "x" ? p.y : p.x)));
      const to = Math.max(...all.map((p) => (axis === "x" ? p.y + p.h : p.x + p.w)));
      out.push({ axis, at: v, from, to });
    }
  }
  return out;
}

export function moveEdge(panels: Panel[], e: Edge, to: number): Panel[] {
  const min = 0.08;
  const before = panels.filter((p) => near(e.axis === "x" ? p.x + p.w : p.y + p.h, e.at));
  const after = panels.filter((p) => near(e.axis === "x" ? p.x : p.y, e.at));
  const lo = Math.max(...before.map((p) => (e.axis === "x" ? p.x : p.y))) + min;
  const hi = Math.min(...after.map((p) => (e.axis === "x" ? p.x + p.w : p.y + p.h))) - min;
  const v = Math.max(lo, Math.min(hi, to));
  return panels.map((p) => {
    if (before.includes(p)) return e.axis === "x" ? { ...p, w: v - p.x } : { ...p, h: v - p.y };
    if (after.includes(p)) return e.axis === "x" ? { ...p, x: v, w: p.x + p.w - v } : { ...p, y: v, h: p.y + p.h - v };
    return p;
  });
}
