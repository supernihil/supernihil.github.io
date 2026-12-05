// Editing operations on the open book. Each one is a single undo step.
import { panelAt, panelRect } from "../comic";
import { DEFAULT_TEXT, SFX_TEXT } from "../fonts";
import { strokesBounds } from "../pen";
import type { Block, BlockType, BookDoc, Page, ShapeKind, Stroke } from "../types";
import { PAGE_SIZE } from "../types";
import { uid } from "../util";
import type { BookStore } from "./store";

export const pageSize = (s: BookStore) => PAGE_SIZE[s.doc.book.aspect];

export function topZ(blocks: Block[]) { return blocks.reduce((m, b) => Math.max(m, b.z), 0) + 1; }

// rotated-rect overlap test against a panel; sets panelId by the block centre and the clipped flag
export function parentFor(page: Page, b: Block, W: number, H: number): Pick<Block, "panelId" | "clipped"> {
  if (page.layout !== "comic" || !page.panelGrid?.length) return { panelId: null, clipped: false };
  const cx = b.x + b.w / 2, cy = b.y + b.h / 2;
  const p = panelAt(page.panelGrid, W, H, page.gutter, cx, cy);
  if (!p) return { panelId: null, clipped: false };
  const r = panelRect(p, W, H, page.gutter);
  const a = (b.rotation * Math.PI) / 180, cos = Math.abs(Math.cos(a)), sin = Math.abs(Math.sin(a));
  const bw = b.w * cos + b.h * sin, bh = b.w * sin + b.h * cos;
  const clipped = cx - bw / 2 < r.x - 0.5 || cy - bh / 2 < r.y - 0.5 || cx + bw / 2 > r.x + r.w + 0.5 || cy + bh / 2 > r.y + r.h + 0.5;
  return { panelId: p.id, clipped };
}

export function reparent(d: BookDoc, ids: Set<string>, W: number, H: number): BookDoc {
  return {
    ...d, blocks: d.blocks.map((b) => {
      if (!ids.has(b.id)) return b;
      const page = d.pages.find((p) => p.id === b.pageId)!;
      const r = parentFor(page, b, W, H);
      return r.panelId === b.panelId && r.clipped === b.clipped ? b : { ...b, ...r };
    }),
  };
}

export function refreshClipping(d: BookDoc, pageId: string, W: number, H: number): BookDoc {
  const page = d.pages.find((p) => p.id === pageId)!;
  const ids = new Set(d.blocks.filter((b) => b.pageId === pageId && b.panelId).map((b) => b.id));
  return page.layout === "comic" ? reparent(d, ids, W, H) : d;
}

export function addBlock(s: BookStore, pageId: string, type: BlockType, opts: { at?: { x: number; y: number }; w?: number; h?: number; shape?: ShapeKind; assetId?: string; text?: string; sfx?: boolean; strokes?: Stroke[]; comic?: boolean } = {}) {
  const { w: W, h: H } = pageSize(s);
  const blocks = s.blocksOf(pageId);
  const comic = opts.comic ?? s.page(pageId)?.layout === "comic";
  let w = opts.w ?? (type === "text" ? W * 0.5 : type === "audio" ? 96 : W * 0.34);
  let h = opts.h ?? (type === "text" ? 120 : type === "audio" ? 96 : W * 0.26);
  if (type === "shape" && (opts.shape === "line" || opts.shape === "arrow")) h = 60;
  if (type === "shape" && (opts.shape === "speech" || opts.shape === "thought")) { w = W * 0.36; h = W * 0.24; }
  const at = opts.at ?? { x: W / 2, y: H / 2 };
  const id = uid();
  const thick = comic ? 6 : 4;
  const style: Block["styleJson"] =
    type === "text" ? (opts.sfx ? { ...SFX_TEXT } : { ...DEFAULT_TEXT, size: comic ? 30 : 36 })
    : type === "shape" ? { fill: opts.shape === "speech" || opts.shape === "thought" ? "#ffffff" : opts.shape === "starburst" ? "#ffd400" : "#ffd6e7", stroke: "#1d1b2f", strokeWidth: thick, ...DEFAULT_TEXT, size: comic ? 28 : 30, align: "center", weight: 700, font: comic ? "hand" : "nunito" }
    : type === "image" ? { radius: 0, borderWidth: comic ? 0 : 0, borderColor: "#1d1b2f" }
    : type === "audio" ? { fill: "#6c4cff" }
    : {};
  if (opts.sfx) { w = W * 0.4; h = 110; }
  // on a comic page, shrink the new thing so it fits inside the box it lands in
  const pg = s.page(pageId);
  if (comic && pg?.panelGrid?.length) {
    const target = panelAt(pg.panelGrid, W, H, pg.gutter, (opts.at ?? { x: W / 2 }).x, (opts.at ?? { y: H / 2 }).y);
    if (target) {
      const r = panelRect(target, W, H, pg.gutter), k = Math.min(1, (r.w - 24) / w, (r.h - 24) / h);
      if (type === "image" || type === "audio") { w *= k; h *= k; } else { w = Math.min(w, r.w - 24); h = Math.min(h, r.h - 24); }
    }
  }
  const b: Block = {
    id, pageId, panelId: null, type, x: at.x - w / 2, y: at.y - h / 2, w, h, rotation: opts.sfx ? -6 : 0, z: topZ(blocks),
    styleJson: style,
    contentJson: type === "text" ? { text: opts.text ?? "" } : type === "shape" ? { shape: opts.shape || "rect", text: opts.text ?? "", tail: { x: 0.25, y: 1 } } : type === "pen" ? { strokes: opts.strokes || [] } : { assetId: opts.assetId },
    clipped: false,
  };
  s.update((d) => reparent({ ...d, blocks: [...d.blocks, b] }, new Set([id]), W, H));
  return id;
}

export function deleteBlocks(s: BookStore, ids: string[]) {
  const set = new Set(ids);
  s.update((d) => ({ ...d, blocks: d.blocks.filter((b) => !set.has(b.id)) }));
}

export function duplicateBlocks(s: BookStore, ids: string[]) {
  const set = new Set(ids);
  const groups = new Map<string, string>();
  const copies: Block[] = [];
  let z = topZ(s.doc.blocks);
  for (const b of s.doc.blocks) if (set.has(b.id)) {
    const g = b.styleJson.groupId;
    copies.push({ ...b, id: uid(), x: b.x + 24, y: b.y + 24, z: z++, styleJson: { ...b.styleJson, locked: false, groupId: g ? (groups.get(g) ?? (groups.set(g, uid()), groups.get(g)!)) : null } });
  }
  const { w: W, h: H } = pageSize(s);
  s.update((d) => reparent({ ...d, blocks: [...d.blocks, ...copies] }, new Set(copies.map((c) => c.id)), W, H));
  return copies.map((c) => c.id);
}

export function reorder(s: BookStore, ids: string[], how: "front" | "back" | "up" | "down") {
  const set = new Set(ids);
  s.update((d) => {
    const pageId = d.blocks.find((b) => set.has(b.id))?.pageId;
    const onPage = d.blocks.filter((b) => b.pageId === pageId).sort((a, b) => a.z - b.z);
    const sel = onPage.filter((b) => set.has(b.id)), rest = onPage.filter((b) => !set.has(b.id));
    let order: Block[];
    if (how === "front") order = [...rest, ...sel];
    else if (how === "back") order = [...sel, ...rest];
    else {
      order = [...onPage];
      const idxs = order.map((b, i) => (set.has(b.id) ? i : -1)).filter((i) => i >= 0);
      if (how === "up") for (const i of idxs.reverse()) { if (i < order.length - 1 && !set.has(order[i + 1].id)) [order[i], order[i + 1]] = [order[i + 1], order[i]]; }
      else for (const i of idxs) { if (i > 0 && !set.has(order[i - 1].id)) [order[i], order[i - 1]] = [order[i - 1], order[i]]; }
    }
    const zOf = new Map(order.map((b, i) => [b.id, i + 1]));
    return { ...d, blocks: d.blocks.map((b) => (zOf.has(b.id) && zOf.get(b.id) !== b.z ? { ...b, z: zOf.get(b.id)! } : b)) };
  });
}

export function align(s: BookStore, ids: string[], how: "l" | "c" | "r" | "t" | "m" | "b") {
  const { w: W, h: H } = pageSize(s);
  const sel = s.doc.blocks.filter((b) => ids.includes(b.id));
  if (!sel.length) return;
  const one = sel.length === 1;
  const x0 = one ? 0 : Math.min(...sel.map((b) => b.x)), y0 = one ? 0 : Math.min(...sel.map((b) => b.y));
  const x1 = one ? W : Math.max(...sel.map((b) => b.x + b.w)), y1 = one ? H : Math.max(...sel.map((b) => b.y + b.h));
  s.setBlocks(ids, (b) => b.styleJson.locked ? {} : ({
    l: { x: x0 }, c: { x: (x0 + x1) / 2 - b.w / 2 }, r: { x: x1 - b.w },
    t: { y: y0 }, m: { y: (y0 + y1) / 2 - b.h / 2 }, b: { y: y1 - b.h },
  }[how]));
  s.update((d) => reparent(d, new Set(ids), W, H), "align");
}

export function setGroup(s: BookStore, ids: string[], on: boolean) {
  const g = on ? uid() : null;
  s.setBlocks(ids, (b) => ({ styleJson: { ...b.styleJson, groupId: g } }));
}

// selecting one member of a group selects the whole group
export function expandGroups(blocks: Block[], ids: string[]) {
  const gs = new Set(blocks.filter((b) => ids.includes(b.id) && b.styleJson.groupId).map((b) => b.styleJson.groupId));
  if (!gs.size) return ids;
  return [...new Set([...ids, ...blocks.filter((b) => b.styleJson.groupId && gs.has(b.styleJson.groupId)).map((b) => b.id)])];
}

// add a finished stroke (page units) to the page's open pen block, or start one
export function commitStroke(s: BookStore, pageId: string, stroke: Stroke, sessionBlockId: string | null): string {
  const { w: W, h: H } = pageSize(s);
  const existing = sessionBlockId ? s.doc.blocks.find((b) => b.id === sessionBlockId && b.pageId === pageId) : null;
  const abs = existing ? (existing.contentJson.strokes || []).map((st) => ({ ...st, points: st.points.map(([x, y, p]) => [x + existing.x, y + existing.y, p] as [number, number, number]) })) : [];
  const all = [...abs, stroke];
  const bb = strokesBounds(all);
  const local = all.map((st) => ({ ...st, points: st.points.map(([x, y, p]) => [Math.round((x - bb.x) * 10) / 10, Math.round((y - bb.y) * 10) / 10, p] as [number, number, number]) }));
  if (existing) {
    s.update((d) => reparent({ ...d, blocks: d.blocks.map((b) => (b.id === existing.id ? { ...b, x: bb.x, y: bb.y, w: bb.w, h: bb.h, rotation: 0, contentJson: { strokes: local } } : b)) }, new Set([existing.id]), W, H));
    return existing.id;
  }
  const id = uid();
  const b: Block = { id, pageId, panelId: null, type: "pen", x: bb.x, y: bb.y, w: bb.w, h: bb.h, rotation: 0, z: topZ(s.blocksOf(pageId)), styleJson: {}, contentJson: { strokes: local }, clipped: false };
  s.update((d) => reparent({ ...d, blocks: [...d.blocks, b] }, new Set([id]), W, H));
  return id;
}
