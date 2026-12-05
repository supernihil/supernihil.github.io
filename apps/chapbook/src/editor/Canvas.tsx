// The page you work on: pointer events only (finger, pen, mouse). One finger moves things, two
// fingers on a selected thing scale and rotate it, two fingers on empty space zoom and pan.
// In draw mode every finger draws its own stroke, so nothing is lost when two fingers draw at once.
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { moveEdge, panelAt, panelRect, sharedEdges, type Edge } from "../comic";
import { strokeHit, strokePath } from "../pen";
import type { Block, Page, Stroke } from "../types";
import { clamp, primeKeyboard } from "../util";
import { Icon } from "../ui/Icon";
import { BlockBody, PanelFrame, backgroundStyle, blockStyle, useAssetUrl, setCaretTarget } from "./PageView";
import { commitStroke, expandGroups, reparent } from "./ops";
import type { BookStore } from "./store";
import { useT } from "../i18n";

export type Tool = "select" | "pen" | "eraser";

interface Props {
  store: BookStore; page: Page; blocks: Block[]; W: number; H: number;
  tool: Tool; penColor: string; penSize: number;
  selection: string[]; setSelection: (ids: string[]) => void;
  editing: string | null; setEditing: (id: string | null) => void;
  panel: string | null; setPanel: (id: string | null) => void;
  multi: boolean;
}

// where a drag began, in screen pixels, with the page scale at that moment. Movement is measured on the
// screen, so the page shifting or rescaling under a still finger (the style sheet opening, the typing
// zoom) is never mistaken for a drag.
type Grab = { x: number; y: number; s: number };
type Op =
  | { kind: "drag"; start: Grab; orig: Map<string, Block>; moved: boolean; pid: number; tapToEdit?: { id: string; x: number; y: number } }
  | { kind: "resize"; handle: "se" | "e" | "s"; id: string; orig: Block; start: Grab }
  | { kind: "rotate"; id: string; orig: Block; center: { x: number; y: number } }
  | { kind: "tail"; id: string; orig: Block }
  | { kind: "pinch"; orig: Map<string, Block>; d0: number; a0: number; c0: { x: number; y: number } }
  | { kind: "view"; d0: number; z0: number; p0: { x: number; y: number }; m0: { x: number; y: number } }
  | { kind: "edge"; axis: "x" | "y"; at: number }
  | null;

const SNAP = 8;

export function Canvas(p: Props) {
  const t = useT();
  const { store, page, blocks, W, H, tool, selection, setSelection } = p;
  const stage = useRef<HTMLDivElement>(null);
  const surface = useRef<HTMLDivElement>(null);
  const [fit, setFit] = useState(1);
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [guides, setGuides] = useState<{ x: number[]; y: number[] }>({ x: [], y: [] });
  const [dropPanel, setDropPanel] = useState<string | null>(null);
  const [live, setLive] = useState<Map<number, Stroke>>(new Map());
  const pointers = useRef(new Map<number, { x: number; y: number; cx: number; cy: number }>());
  const op = useRef<Op>(null);
  const penSession = useRef<string | null>(null);
  const longPress = useRef<number | null>(null);
  const lastTap = useRef<{ id: string; at: number } | null>(null);
  const bgUrl = useAssetUrl(page.background.type === "image" ? page.background.assetId : null);
  const scale = fit * zoom;

  // fit the page in the available space; reflow on rotate/resize
  useLayoutEffect(() => {
    const el = stage.current!;
    const ro = new ResizeObserver(() => {
      const r = el.getBoundingClientRect();
      setFit(Math.max(0.05, Math.min((r.width - 24) / W, (r.height - 24) / H)));
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [W, H]);
  useEffect(() => { setZoom(1); setPan({ x: 0, y: 0 }); penSession.current = null; }, [page.id]);
  // rescue: anything that ended up completely off the page (older versions let it be dragged away)
  // is brought back to the nearest edge when the page opens
  useEffect(() => {
    const lost = blocks.filter((b) => b.x >= W || b.y >= H || b.x + b.w <= 0 || b.y + b.h <= 0);
    if (lost.length) store.setBlocks(lost.map((b) => b.id), (b) => ({
      x: Math.min(Math.max(b.x, 0), Math.max(0, W - b.w)), y: Math.min(Math.max(b.y, 0), Math.max(0, H - b.h)),
    }));
  }, [page.id]);

  // Typing: on-screen keyboards cover the bottom of the screen. Zoom in until the text is big enough to read
  // and move the page so the caret stays inside what is still visible; put the view back afterwards.
  const beforeTyping = useRef<{ zoom: number; pan: { x: number; y: number } } | null>(null);
  const fitRef = useRef(fit); fitRef.current = fit;
  const zoomRef = useRef(zoom); zoomRef.current = zoom;
  useEffect(() => {
    if (!p.editing) {
      if (beforeTyping.current) { setZoom(beforeTyping.current.zoom); setPan(beforeTyping.current.pan); beforeTyping.current = null; }
      if (window.scrollY || window.scrollX) window.scrollTo(0, 0);   // iOS may have scrolled the page for the keyboard
      return;
    }
    const b = blocks.find((x) => x.id === p.editing);
    if (!b) return;
    if (!beforeTyping.current) beforeTyping.current = { zoom, pan };
    const fontPx = (b.styleJson.size || 32) * fitRef.current * zoomRef.current;
    if (fontPx < 18) setZoom(Math.min(4, (18 / ((b.styleJson.size || 32) * fitRef.current))));
    let raf = 0;
    const follow = () => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => {
        const el = document.querySelector<HTMLElement>(".text-edit");
        if (!el) return;
        const vv = window.visualViewport;
        // getBoundingClientRect and visualViewport.offsetTop are both relative to the layout viewport
        const vTop = (vv?.offsetTop ?? 0) + 64, vBottom = (vv ? vv.offsetTop + vv.height : innerHeight) - 24;
        const vLeft = (vv?.offsetLeft ?? 0) + 12, vRight = (vv ? vv.offsetLeft + vv.width : innerWidth) - 12;
        const line = (b.styleJson.size || 32) * 1.3 * fitRef.current * zoomRef.current;
        let r: DOMRect | null = null;
        const sel = getSelection();
        if (sel?.rangeCount && el.contains(sel.anchorNode)) { const rr = sel.getRangeAt(0).getBoundingClientRect(); if (rr.height) r = rr; }
        if (!r) { const er = el.getBoundingClientRect(); r = new DOMRect(er.left, Math.max(er.top, er.bottom - line), er.width, Math.min(er.height, line)); }
        let dx = 0, dy = 0;
        if (r.bottom > vBottom) dy = vBottom - r.bottom; else if (r.top < vTop) dy = vTop - r.top;
        if (r.right > vRight) dx = vRight - r.right; else if (r.left < vLeft) dx = vLeft - r.left;
        if (Math.abs(dx) > 1 || Math.abs(dy) > 1) setPan((q) => ({ x: q.x + dx, y: q.y + dy }));
      });
    };
    follow();
    const timers = [150, 400, 800].map((ms) => setTimeout(follow, ms));   // keyboards slide in over a few hundred ms
    const vv = window.visualViewport;
    vv?.addEventListener("resize", follow); vv?.addEventListener("scroll", follow);
    document.addEventListener("selectionchange", follow);
    return () => {
      cancelAnimationFrame(raf); timers.forEach(clearTimeout);
      vv?.removeEventListener("resize", follow); vv?.removeEventListener("scroll", follow);
      document.removeEventListener("selectionchange", follow);
    };
  }, [p.editing]);
  useEffect(() => { penSession.current = null; }, [tool, p.penColor, p.penSize]);

  const toPage = (cx: number, cy: number) => {
    const r = surface.current!.getBoundingClientRect();
    return { x: (cx - r.left) / scale, y: (cy - r.top) / scale };
  };
  const byId = (id: string) => blocks.find((b) => b.id === id);
  // drawing stays on the page: a line that leaves the page is cut there and picks up again where it comes back
  const onPage = (st: Stroke): Stroke[] => {
    const runs: Stroke[] = [];
    let cur: Stroke["points"] = [];
    for (const q of st.points) {
      if (q[0] >= 0 && q[1] >= 0 && q[0] <= W && q[1] <= H) cur.push(q);
      else if (cur.length) { runs.push({ ...st, points: cur }); cur = []; }
    }
    if (cur.length) runs.push({ ...st, points: cur });
    return runs;
  };

  // ---- snapping ---------------------------------------------------------------------------
  function snapMove(sel: Block[], dx: number, dy: number) {
    const x0 = Math.min(...sel.map((b) => b.x)) + dx, y0 = Math.min(...sel.map((b) => b.y)) + dy;
    const x1 = Math.max(...sel.map((b) => b.x + b.w)) + dx, y1 = Math.max(...sel.map((b) => b.y + b.h)) + dy;
    const ids = new Set(sel.map((b) => b.id));
    const xs = [0, W / 2, W], ys = [0, H / 2, H];
    for (const b of blocks) if (!ids.has(b.id)) { xs.push(b.x, b.x + b.w / 2, b.x + b.w); ys.push(b.y, b.y + b.h / 2, b.y + b.h); }
    if (page.layout === "comic") for (const pn of page.panelGrid || []) { const r = panelRect(pn, W, H, page.gutter); xs.push(r.x, r.x + r.w); ys.push(r.y, r.y + r.h); }
    const th = SNAP / scale;
    let bx = 0, by = 0, gx: number[] = [], gy: number[] = [], best = th;
    for (const c of [x0, (x0 + x1) / 2, x1]) for (const s of xs) if (Math.abs(s - c) < best) { best = Math.abs(s - c); bx = s - c; gx = [s]; }
    best = th;
    for (const c of [y0, (y0 + y1) / 2, y1]) for (const s of ys) if (Math.abs(s - c) < best) { best = Math.abs(s - c); by = s - c; gy = [s]; }
    return { dx: dx + bx, dy: dy + by, gx, gy };
  }

  // ---- pointer handling -------------------------------------------------------------------
  function down(e: React.PointerEvent) {
    if (p.editing && (e.target as HTMLElement).closest(".text-edit")) return;
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    const pt = toPage(e.clientX, e.clientY);
    pointers.current.set(e.pointerId, { ...pt, cx: e.clientX, cy: e.clientY });
    const n = pointers.current.size;

    if (tool === "pen") {
      setLive((m) => new Map(m).set(e.pointerId, { points: [[pt.x, pt.y, e.pointerType === "pen" ? e.pressure : 0.5]], color: p.penColor, size: p.penSize }));
      return;
    }
    if (tool === "eraser") { erase(pt); return; }

    if (n === 2) {
      clearTimeout(longPress.current!);
      const [a, b] = [...pointers.current.values()];
      const d0 = Math.hypot(a.cx - b.cx, a.cy - b.cy), a0 = Math.atan2(b.cy - a.cy, b.cx - a.cx);
      const sel = selection.map(byId).filter((x): x is Block => !!x && !x.styleJson.locked);
      if (op.current?.kind === "drag" && sel.length) {
        const c0 = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
        op.current = { kind: "pinch", orig: new Map(sel.map((x) => [x.id, x])), d0, a0, c0 };
      } else {
        op.current = { kind: "view", d0, z0: zoom, p0: pan, m0: { x: (a.cx + b.cx) / 2, y: (a.cy + b.cy) / 2 } };
      }
      return;
    }
    if (n > 2) return;

    const target = e.target as HTMLElement;
    const handle = target.closest<HTMLElement>("[data-handle]");
    if (handle) {
      const id = handle.dataset.id!, h = handle.dataset.handle!;
      const b = byId(id)!;
      if (h === "rot") op.current = { kind: "rotate", id, orig: b, center: { x: b.x + b.w / 2, y: b.y + b.h / 2 } };
      else if (h === "tail") op.current = { kind: "tail", id, orig: b };
      else if (h === "move") {
        const movable = expandGroups(blocks, [id]).map(byId).filter((x): x is Block => !!x && !x.styleJson.locked);
        op.current = { kind: "drag", start: { x: e.clientX, y: e.clientY, s: scale }, orig: new Map(movable.map((x) => [x.id, x])), moved: false, pid: e.pointerId };
      }
      else op.current = { kind: "resize", handle: h as "se" | "e" | "s", id, orig: b, start: { x: e.clientX, y: e.clientY, s: scale } };
      return;
    }
    const edge = target.closest<HTMLElement>("[data-edge]");
    if (edge) { op.current = { kind: "edge", axis: edge.dataset.axis as "x" | "y", at: +edge.dataset.at! }; return; }

    const el = target.closest<HTMLElement>("[data-block]");
    if (el) {
      const id = el.dataset.block!;
      const now = performance.now();
      const dbl = lastTap.current && lastTap.current.id === id && now - lastTap.current.at < 350;
      lastTap.current = { id, at: now };
      const b = byId(id)!;
      const writable = (b.type === "text" || (b.type === "shape" && b.contentJson.shape !== "line" && b.contentJson.shape !== "arrow")) && !b.styleJson.locked;
      if (dbl && writable) {
        startTyping(id, e.clientX, e.clientY); op.current = null; return;
      }
      // one tap (no drag) on text or a speech/thought bubble starts typing right where the finger was;
      // other shapes select on the first tap and type on a double tap
      const wordy = b.type === "text" || (b.type === "shape" && (b.contentJson.shape === "speech" || b.contentJson.shape === "thought"));
      const tapToEdit = writable && !p.multi && (wordy || (selection.length === 1 && selection[0] === id)) ? { id, x: e.clientX, y: e.clientY } : undefined;
      let sel = selection.includes(id) ? selection : p.multi ? [...selection, id] : [id];
      if (p.multi && selection.includes(id) && !dbl) sel = selection.filter((x) => x !== id);
      sel = expandGroups(blocks, sel);
      setSelection(sel);
      p.setPanel(null);
      if (p.editing && p.editing !== id) p.setEditing(null);
      const movable = blocks.filter((x) => sel.includes(x.id) && !x.styleJson.locked);
      op.current = { kind: "drag", start: { x: e.clientX, y: e.clientY, s: scale }, orig: new Map(movable.map((x) => [x.id, x])), moved: false, pid: e.pointerId, tapToEdit };
      clearTimeout(longPress.current!);
      longPress.current = window.setTimeout(() => {
        // long press = add to selection (multi-select without the toggle)
        if (op.current?.kind === "drag" && !op.current.moved && !p.multi) setSelection(expandGroups(blocks, [...new Set([...selection, id])]));
      }, 550);
      return;
    }
    // empty space
    p.setEditing(null);
    setSelection([]);
    if (page.layout === "comic") {
      const hit = panelAt(page.panelGrid || [], W, H, page.gutter, pt.x, pt.y);
      p.setPanel(hit?.id ?? null);
    } else p.setPanel(null);
    op.current = null;
  }

  function erase(pt: { x: number; y: number }) {
    const r = 10;
    let changed = false;
    const next = blocks.map((b) => {
      if (b.type !== "pen" || b.styleJson.locked) return b;
      const lx = pt.x - b.x, ly = pt.y - b.y;
      if (lx < -r || ly < -r || lx > b.w + r || ly > b.h + r) return b;
      const keep = (b.contentJson.strokes || []).filter((s) => !strokeHit(s, lx, ly, r));
      if (keep.length === (b.contentJson.strokes || []).length) return b;
      changed = true;
      return { ...b, contentJson: { strokes: keep } };
    });
    if (!changed) return;
    const ids = new Set(next.filter((b) => b.type === "pen" && !(b.contentJson.strokes || []).length).map((b) => b.id));
    store.update((d) => ({ ...d, blocks: d.blocks.map((b) => next.find((n) => n.id === b.id) ?? b).filter((b) => !ids.has(b.id)) }), "erase");
  }

  function move(e: React.PointerEvent) {
    const pt = toPage(e.clientX, e.clientY);
    const prev = pointers.current.get(e.pointerId);
    if (!prev) return;
    pointers.current.set(e.pointerId, { ...pt, cx: e.clientX, cy: e.clientY });

    if (tool === "pen") {
      // coalesced events give smooth strokes from fast pencils
      const evs = (e.nativeEvent as PointerEvent).getCoalescedEvents?.() || [e.nativeEvent];
      setLive((m) => {
        const s = m.get(e.pointerId);
        if (!s) return m;
        const pts = [...s.points];
        for (const ce of evs) { const q = toPage(ce.clientX, ce.clientY); pts.push([q.x, q.y, ce.pointerType === "pen" ? ce.pressure : 0.5]); }
        return new Map(m).set(e.pointerId, { ...s, points: pts });
      });
      return;
    }
    if (tool === "eraser") { if (e.buttons || e.pointerType === "touch") erase(pt); return; }

    const o = op.current;
    if (!o) return;
    if (o.kind === "drag") {
      if (e.pointerId !== o.pid) return;
      const dx = (e.clientX - o.start.x) / o.start.s, dy = (e.clientY - o.start.y) / o.start.s;
      // fingers wobble: a touch has to travel a little further than a mouse before it counts as a drag
      if (!o.moved && Math.hypot(e.clientX - o.start.x, e.clientY - o.start.y) < (e.pointerType === "touch" ? 10 : 4)) return;
      o.moved = true;
      clearTimeout(longPress.current!);
      const orig = [...o.orig.values()];
      if (!orig.length) return;
      const s = snapMove(orig, dx, dy);
      setGuides({ x: s.gx, y: s.gy });
      // things stay on the page: dragged to an edge they stop there (something bigger than the page
      // can slide around but never uncover the page completely)
      const x0 = Math.min(...orig.map((b) => b.x)), y0 = Math.min(...orig.map((b) => b.y));
      const x1 = Math.max(...orig.map((b) => b.x + b.w)), y1 = Math.max(...orig.map((b) => b.y + b.h));
      const fit = (d: number, lo: number, hi: number, size: number) => { const a = -lo, z = size - hi; return Math.min(Math.max(d, Math.min(a, z)), Math.max(a, z)); };
      const mx = fit(s.dx, x0, x1, W), my = fit(s.dy, y0, y1, H);
      store.setBlocks([...o.orig.keys()], (b) => ({ x: o.orig.get(b.id)!.x + mx, y: o.orig.get(b.id)!.y + my }), "drag");
      if (page.layout === "comic") setDropPanel(panelAt(page.panelGrid || [], W, H, page.gutter, pt.x, pt.y)?.id ?? null);
    } else if (o.kind === "resize") {
      const b = o.orig, a = (b.rotation * Math.PI) / 180;
      const dx = (e.clientX - o.start.x) / o.start.s, dy = (e.clientY - o.start.y) / o.start.s;
      const lx = dx * Math.cos(a) + dy * Math.sin(a), ly = -dx * Math.sin(a) + dy * Math.cos(a);
      let w = o.handle === "s" ? b.w : Math.max(20, b.w + lx), h = o.handle === "e" ? b.h : Math.max(20, b.h + ly);
      if (o.handle === "se" && (b.type === "image" || b.type === "audio" || b.type === "pen")) { const k = Math.max(w / b.w, h / b.h); w = b.w * k; h = b.h * k; }
      // keep the top-left corner fixed in world space
      const tlx = b.x + b.w / 2 - (b.w / 2) * Math.cos(a) + (b.h / 2) * Math.sin(a), tly = b.y + b.h / 2 - (b.w / 2) * Math.sin(a) - (b.h / 2) * Math.cos(a);
      const cx = tlx + (w / 2) * Math.cos(a) - (h / 2) * Math.sin(a), cy = tly + (w / 2) * Math.sin(a) + (h / 2) * Math.cos(a);
      const patch: Partial<Block> = { x: cx - w / 2, y: cy - h / 2, w, h };
      if (b.type === "pen") {
        const k = w / b.w;
        patch.contentJson = { strokes: (b.contentJson.strokes || []).map((st) => ({ ...st, size: st.size * k, points: st.points.map(([x, y, pr]) => [x * k, y * k, pr] as [number, number, number]) })) };
      }
      if (b.type === "text" && o.handle === "se") patch.styleJson = { ...b.styleJson, size: Math.max(8, Math.round((b.styleJson.size || 36) * (w / b.w))) };
      store.setBlocks([o.id], () => patch, "resize");
    } else if (o.kind === "rotate") {
      let deg = (Math.atan2(pt.y - o.center.y, pt.x - o.center.x) * 180) / Math.PI + 90;
      for (const s of [0, 90, 180, 270, 360, -90]) if (Math.abs(deg - s) < 4) deg = s;
      store.setBlocks([o.id], () => ({ rotation: ((Math.round(deg) % 360) + 360) % 360 }), "rotate");
    } else if (o.kind === "tail") {
      const b = o.orig, a = (-b.rotation * Math.PI) / 180;
      const cx = b.x + b.w / 2, cy = b.y + b.h / 2, rx = pt.x - cx, ry = pt.y - cy;
      const lx = rx * Math.cos(a) - ry * Math.sin(a) + b.w / 2, ly = rx * Math.sin(a) + ry * Math.cos(a) + b.h / 2;
      store.setBlocks([o.id], (x) => ({ contentJson: { ...x.contentJson, tail: { x: clamp(lx / b.w, -0.5, 1.5), y: clamp(ly / b.h, 0.8, 1.8) } } }), "tail");
    } else if (o.kind === "pinch" || o.kind === "view") {
      const pts = [...pointers.current.values()];
      if (pts.length < 2) return;
      const [a, b] = pts;
      const d = Math.hypot(a.cx - b.cx, a.cy - b.cy), ang = Math.atan2(b.cy - a.cy, b.cx - a.cx);
      if (o.kind === "view") {
        const z = clamp(o.z0 * (d / o.d0), 0.5, 4);
        const m = { x: (a.cx + b.cx) / 2, y: (a.cy + b.cy) / 2 };
        setZoom(z);
        setPan({ x: o.p0.x + (m.x - o.m0.x), y: o.p0.y + (m.y - o.m0.y) });
      } else {
        const k = clamp(d / o.d0, 0.1, 10), ra = ang - o.a0, rot = (ra * 180) / Math.PI;
        const c = o.c0;
        store.setBlocks([...o.orig.keys()], (blk) => {
          const ob = o.orig.get(blk.id)!;
          const ox = ob.x + ob.w / 2 - c.x, oy = ob.y + ob.h / 2 - c.y;
          const nx = c.x + (ox * Math.cos(ra) - oy * Math.sin(ra)) * k, ny = c.y + (ox * Math.sin(ra) + oy * Math.cos(ra)) * k;
          const w = Math.max(20, ob.w * k), h = Math.max(20, ob.h * k);
          const patch: Partial<Block> = { x: nx - w / 2, y: ny - h / 2, w, h, rotation: ((Math.round(ob.rotation + rot) % 360) + 360) % 360 };
          if (ob.type === "pen") patch.contentJson = { strokes: (ob.contentJson.strokes || []).map((st) => ({ ...st, size: st.size * k, points: st.points.map(([x, y, pr]) => [x * k, y * k, pr] as [number, number, number]) })) };
          if (ob.type === "text") patch.styleJson = { ...ob.styleJson, size: Math.max(8, Math.round((ob.styleJson.size || 36) * k)) };
          return patch;
        }, "pinch");
      }
    } else if (o.kind === "edge") {
      const m = Math.max(14, page.gutter);
      const v = o.axis === "x" ? (pt.x - m) / (W - 2 * m) : (pt.y - m) / (H - 2 * m);
      const e2 = sharedEdges(page.panelGrid || []).find((x) => x.axis === o.axis && Math.abs(x.at - o.at) < 1e-3);
      if (!e2) return;
      const next = moveEdge(page.panelGrid || [], e2, v);
      // the edge now sits wherever moveEdge clamped it to
      const starts = next.map((pn) => (o.axis === "x" ? pn.x : pn.y));
      op.current = { kind: "edge", axis: o.axis, at: starts.reduce((best, x) => (Math.abs(x - v) < Math.abs(best - v) ? x : best), starts[0]) };
      store.update((d) => {
        const pages = d.pages.map((pg) => (pg.id === page.id ? { ...pg, panelGrid: next } : pg));
        const ids = new Set(d.blocks.filter((b) => b.pageId === page.id && b.panelId).map((b) => b.id));
        return reparent({ ...d, pages }, ids, W, H);
      }, "edge");
    }
  }

  function startTyping(id: string, x: number, y: number) {
    primeKeyboard();
    setCaretTarget({ x, y });
    p.setEditing(id); setSelection([id]);
  }

  function up(e: React.PointerEvent) {
    clearTimeout(longPress.current!);
    pointers.current.delete(e.pointerId);
    if (tool === "pen") {
      const s = live.get(e.pointerId);
      setLive((m) => { const n = new Map(m); n.delete(e.pointerId); return n; });
      if (s) for (const run of onPage(s)) {
        if (run.points.length === 1) run.points.push([run.points[0][0] + 0.1, run.points[0][1] + 0.1, run.points[0][2]]);
        penSession.current = commitStroke(store, page.id, run, penSession.current);
      }
      return;
    }
    if (tool === "eraser") { store.seal(); return; }
    const o = op.current;
    if (o?.kind === "drag" && o.moved) {
      store.update((d) => reparent(d, new Set(o.orig.keys()), W, H), "drag");
    } else if (o?.kind === "drag" && o.tapToEdit) {
      startTyping(o.tapToEdit.id, o.tapToEdit.x, o.tapToEdit.y);
    } else if (o?.kind === "resize" || o?.kind === "rotate" || o?.kind === "pinch") {
      const ids = o.kind === "pinch" ? new Set(o.orig.keys()) : new Set([o.id]);
      store.update((d) => reparent(d, ids, W, H), o.kind);
    }
    if (pointers.current.size === 0) { op.current = null; store.seal(); setGuides({ x: [], y: [] }); setDropPanel(null); }
    else if (o?.kind === "pinch" || o?.kind === "view") op.current = null;
  }

  const onWheel = (e: React.WheelEvent) => {
    if (!e.ctrlKey && !e.metaKey) { setPan((q) => ({ x: q.x - e.deltaX, y: q.y - e.deltaY })); return; }
    setZoom((z) => clamp(z * (e.deltaY < 0 ? 1.1 : 0.9), 0.5, 4));
  };

  // ---- drawing ----------------------------------------------------------------------------------
  const sorted = [...blocks].sort((a, b) => a.z - b.z);
  const panelIds = new Set((page.layout === "comic" ? page.panelGrid || [] : []).map((x) => x.id));
  const selSet = new Set(selection);
  const draw = (b: Block) => (
    <div key={b.id} data-block={b.id} style={blockStyle(b)} className={`blk ${selSet.has(b.id) ? "is-sel" : ""} ${b.styleJson.locked ? "is-locked" : ""}`}
      role="img" aria-label={b.type === "image" ? t("block.image") : b.type === "text" ? (b.contentJson.text || t("block.text")) : t(`block.${b.type}`)}>
      <BlockBody block={b} editing={p.editing === b.id} onText={(text) => {
        store.setBlocks([b.id], (x) => ({ contentJson: { ...x.contentJson, text } }), `text:${b.id}`);
        // grow text boxes so words never vanish
        const el = document.querySelector<HTMLElement>(`[data-block="${b.id}"] .text-edit`);
        if (el && b.type === "text") { const need = el.scrollHeight + 18; if (need > b.h) store.setBlocks([b.id], () => ({ h: need }), `text:${b.id}`); }
      }} />
      {b.clipped && <span className="clip-badge" style={{ transform: `scale(${1 / scale})` }}>{t("clipped")}</span>}
      {b.styleJson.link && <span className="link-badge" style={{ transform: `scale(${1 / scale})` }}>🔗</span>}
    </div>
  );

  const hs = 30 / scale;   // handle size in page units, ~30 css px on screen
  const single = selection.length === 1 ? byId(selection[0]) : null;

  return (
    <div className={`stage tool-${tool}`} ref={stage} onWheel={onWheel}>
      <div className="stage-inner" style={{ transform: `translate(${pan.x}px, ${pan.y}px)` }}>
        <div className="page-sizer" style={{ width: W * scale, height: H * scale }}>
        <div className="page-surface editing" ref={surface}
          style={{ width: W, height: H, transform: `scale(${scale})`, transformOrigin: "0 0", ...backgroundStyle(page.background, bgUrl) }}
          onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up}>
          {page.layout === "comic" && (
            <PanelFrame page={page} W={W} H={H} highlight={dropPanel} selected={p.panel}>
              {(pid) => sorted.filter((b) => b.panelId === pid).map(draw)}
            </PanelFrame>
          )}
          {sorted.filter((b) => !b.panelId || !panelIds.has(b.panelId)).map(draw)}

          {/* selection outlines and handles (drawn above everything, in page units) */}
          {selection.map(byId).filter((b): b is Block => !!b).map((b) => (
            <div key={`s-${b.id}`} className="sel-box" style={{ ...blockStyle(b), zIndex: 10000, outlineWidth: 3 / scale, outlineOffset: 2 / scale }}>
              {single?.id === b.id && !b.styleJson.locked && (
                <>
                  {/* a grip to move the thing; always there, also while typing in it */}
                  <span data-handle="move" data-id={b.id} className="handle move" title={t("sel.move")} style={{ width: hs * 1.3, height: hs * 1.3, left: -hs * 1.5, top: -hs * 1.5 }}><Icon name="move" size={Math.round(hs * 0.8)} /></span>
                  <span data-handle="se" data-id={b.id} className="handle" style={{ width: hs, height: hs, right: -hs / 2, bottom: -hs / 2 }} />
                  {b.type !== "image" && b.type !== "audio" && b.type !== "pen" && <span data-handle="e" data-id={b.id} className="handle side" style={{ width: hs * 0.7, height: hs * 1.2, right: -hs * 0.35, top: `calc(50% - ${hs * 0.6}px)` }} />}
                  {b.type !== "image" && b.type !== "audio" && b.type !== "pen" && b.type !== "text" && <span data-handle="s" data-id={b.id} className="handle side" style={{ width: hs * 1.2, height: hs * 0.7, bottom: -hs * 0.35, left: `calc(50% - ${hs * 0.6}px)` }} />}
                  <span data-handle="rot" data-id={b.id} className="handle rot" style={{ width: hs, height: hs, left: `calc(50% - ${hs / 2}px)`, top: -hs * 1.8 }} />
                  {b.type === "shape" && (b.contentJson.shape === "speech" || b.contentJson.shape === "thought") && (
                    <span data-handle="tail" data-id={b.id} className="handle tail" style={{ width: hs, height: hs, left: (b.contentJson.tail?.x ?? 0.25) * b.w - hs / 2, top: (b.contentJson.tail?.y ?? 1) * b.h - hs / 2 }} />
                  )}
                </>
              )}
            </div>
          ))}

          {/* gutter handles on comic pages while a panel is selected */}
          {page.layout === "comic" && p.panel && <EdgeHandles page={page} W={W} H={H} scale={scale} />}

          {guides.x.map((x) => <div key={`gx${x}`} className="guide" style={{ left: x, top: 0, width: 1.5 / scale, height: H }} />)}
          {guides.y.map((y) => <div key={`gy${y}`} className="guide" style={{ top: y, left: 0, height: 1.5 / scale, width: W }} />)}

          {live.size > 0 && (
            <svg width={W} height={H} style={{ position: "absolute", inset: 0, zIndex: 10001, pointerEvents: "none", overflow: "visible" }}>
              {[...live.values()].flatMap((s) => onPage(s)).map((s, i) => <path key={i} d={strokePath(s)} fill={s.color} />)}
            </svg>
          )}
        </div>
        </div>
      </div>
    </div>
  );
}

function EdgeHandles({ page, W, H, scale }: { page: Page; W: number; H: number; scale: number }) {
  const edges: Edge[] = sharedEdges(page.panelGrid || []);
  const m = Math.max(14, page.gutter), iw = W - 2 * m, ih = H - 2 * m, s = 26 / scale;
  return (
    <>
      {edges.map((e) => {
        const style = e.axis === "x"
          ? { left: m + e.at * iw - s / 2, top: m + ((e.from + e.to) / 2) * ih - s * 1.2, width: s, height: s * 2.4 }
          : { top: m + e.at * ih - s / 2, left: m + ((e.from + e.to) / 2) * iw - s * 1.2, height: s, width: s * 2.4 };
        return <span key={`${e.axis}${e.at}`} className="edge-handle" data-edge="1" data-axis={e.axis} data-at={e.at} style={{ ...style, zIndex: 10002 }} />;
      })}
    </>
  );
}

