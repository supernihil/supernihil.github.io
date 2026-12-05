// Draws a page onto a canvas: used for PDF export. Mirrors what PageView draws in the DOM.
// Images are decoded one page at a time and closed right after.
import { getAsset } from "./db";
import { cssFont, FONTS, LINE_HEIGHT, TEXT_PAD, wrapLines } from "./fonts";
import { panelRect } from "./comic";
import { roughRect } from "./shapes";
import { dashArray, strokeLine, strokePath } from "./pen";
import { isOpenShape, shapePath, textBox } from "./shapes";
import type { Background, Block, Page, Panel } from "./types";

type Ctx = CanvasRenderingContext2D;
export type Layer = { kind: "all" } | { kind: "background" } | { kind: "free" } | { kind: "panel"; panel: Panel };

export async function decodeImages(ids: string[]) {
  const map = new Map<string, ImageBitmap>();
  for (const id of new Set(ids)) {
    const a = await getAsset(id);
    if (a && a.kind === "image") map.set(id, await createImageBitmap(a.blob));
  }
  return map;
}
export const closeImages = (m: Map<string, ImageBitmap>) => { for (const b of m.values()) b.close(); m.clear(); };

export function imageIdsOf(page: Page, blocks: Block[]) {
  const ids = blocks.filter((b) => b.type === "image" && b.contentJson.assetId).map((b) => b.contentJson.assetId!);
  if (page.background.type === "image") ids.push(page.background.assetId);
  return ids;
}

export function drawBackground(ctx: Ctx, bg: Background, W: number, H: number, imgs: Map<string, ImageBitmap>) {
  if (bg.type === "solid") { ctx.fillStyle = bg.color; ctx.fillRect(0, 0, W, H); return; }
  if (bg.type === "gradient") {
    const a = ((bg.angle - 90) * Math.PI) / 180, r = Math.hypot(W, H) / 2;
    const g = ctx.createLinearGradient(W / 2 - Math.cos(a) * r, H / 2 - Math.sin(a) * r, W / 2 + Math.cos(a) * r, H / 2 + Math.sin(a) * r);
    g.addColorStop(0, bg.from); g.addColorStop(1, bg.to);
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, H); return;
  }
  if (bg.type === "image") {
    ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, W, H);
    const im = imgs.get(bg.assetId);
    if (!im) return;
    const s = bg.fit === "cover" ? Math.max(W / im.width, H / im.height) : Math.min(W / im.width, H / im.height);
    const w = im.width * s, h = im.height * s;
    ctx.drawImage(im, (W - w) / 2, (H - h) / 2, w, h);
    return;
  }
  ctx.fillStyle = bg.bg; ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = bg.color; ctx.strokeStyle = bg.color;
  const c = 32;
  if (bg.pattern === "dots") { for (let y = c / 2; y < H; y += c) for (let x = c / 2; x < W; x += c) { ctx.beginPath(); ctx.arc(x, y, 3, 0, Math.PI * 2); ctx.fill(); } }
  else if (bg.pattern === "grid") { ctx.lineWidth = 1.5; for (let x = 0; x <= W; x += c) { ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, H); ctx.stroke(); } for (let y = 0; y <= H; y += c) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(W, y); ctx.stroke(); } }
  else if (bg.pattern === "lines") { ctx.lineWidth = 1.5; for (let y = c; y <= H; y += c) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(W, y); ctx.stroke(); } }
  else if (bg.pattern === "stripes") { ctx.lineWidth = c / 2; for (let x = -H; x < W + H; x += c * 1.4) { ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x + H, H); ctx.stroke(); } }
  else if (bg.pattern === "checks") { for (let y = 0; y < H; y += c) for (let x = 0; x < W; x += c) if (((x + y) / c) % 2 === 0) ctx.fillRect(x, y, c, c); }
}

function drawText(ctx: Ctx, text: string, b: { w: number; h: number }, s: Block["styleJson"], box = { x: 0, y: 0, w: b.w, h: b.h }, vcenter = false) {
  ctx.font = cssFont(s);
  ctx.textBaseline = "top";
  const size = s.size || 36, lh = size * LINE_HEIGHT;
  const maxW = box.w - TEXT_PAD * 2;
  const lines = wrapLines(ctx, text, maxW);
  const total = lines.length * lh;
  let y = box.y + TEXT_PAD + (vcenter ? Math.max(0, (box.h - TEXT_PAD * 2 - total) / 2) : 0);
  for (const line of lines) {
    const w = ctx.measureText(line).width;
    const x = s.align === "center" ? box.x + (box.w - w) / 2 : s.align === "right" ? box.x + box.w - TEXT_PAD - w : box.x + TEXT_PAD;
    if (s.highlight && line) { ctx.fillStyle = s.highlight; ctx.fillRect(x - 3, y + lh * 0.06, w + 6, lh * 0.9); }
    const ty = y + (lh - size) / 2;
    if (s.outline) { ctx.lineJoin = "round"; ctx.lineWidth = Math.max(2, size / 9); ctx.strokeStyle = s.outline; ctx.strokeText(line, x, ty); }
    ctx.fillStyle = s.color || "#000";
    ctx.fillText(line, x, ty);
    y += lh;
  }
}

export function drawBlock(ctx: Ctx, b: Block, imgs: Map<string, ImageBitmap>) {
  const s = b.styleJson, c = b.contentJson;
  ctx.save();
  ctx.translate(b.x + b.w / 2, b.y + b.h / 2);
  ctx.rotate((b.rotation * Math.PI) / 180);
  ctx.translate(-b.w / 2, -b.h / 2);
  ctx.globalAlpha = s.opacity ?? 1;
  if (b.type === "text") drawText(ctx, c.text || "", b, s);
  else if (b.type === "shape" && c.shape) {
    const sw = s.strokeWidth ?? 4;
    const p = new Path2D(shapePath(c.shape, b.w, b.h, c, sw, s.radius ?? 14));
    if (!isOpenShape(c.shape) && s.fill && s.fill !== "transparent") { ctx.fillStyle = s.fill; ctx.fill(p); }
    if (sw > 0 && s.stroke) { ctx.lineWidth = sw; ctx.strokeStyle = s.stroke; ctx.lineJoin = "round"; ctx.lineCap = "round"; ctx.stroke(p); }
    if (c.text) drawText(ctx, c.text, b, s, textBox(c.shape, b.w, b.h), true);
  } else if (b.type === "image") {
    const im = c.assetId ? imgs.get(c.assetId) : undefined;
    const r = Math.min(s.radius || 0, b.w / 2, b.h / 2);
    const clip = new Path2D();
    clip.roundRect(0, 0, b.w, b.h, r);
    if (im) {
      const cr = c.crop || { l: 0, t: 0, r: 0, b: 0 };
      const sx = cr.l * im.width, sy = cr.t * im.height, sw = im.width * (1 - cr.l - cr.r), sh = im.height * (1 - cr.t - cr.b);
      ctx.save(); ctx.clip(clip);
      // object-fit: cover inside the block
      const sc = Math.max(b.w / sw, b.h / sh), dw = sw * sc, dh = sh * sc;
      ctx.drawImage(im, sx, sy, sw, sh, (b.w - dw) / 2, (b.h - dh) / 2, dw, dh);
      ctx.restore();
    }
    if (s.borderWidth) { ctx.lineWidth = s.borderWidth; ctx.strokeStyle = s.borderColor || "#000"; const bp = new Path2D(); const i = s.borderWidth / 2; bp.roundRect(i, i, b.w - 2 * i, b.h - 2 * i, Math.max(0, r - i)); ctx.stroke(bp); }
  } else if (b.type === "pen") {
    for (const st of c.strokes || []) {
      if (st.dashed) {
        ctx.save(); ctx.strokeStyle = st.color; ctx.lineWidth = st.size; ctx.lineCap = "round"; ctx.lineJoin = "round";
        ctx.setLineDash(dashArray(st).split(" ").map(Number)); ctx.stroke(new Path2D(strokeLine(st))); ctx.restore();
      } else { ctx.fillStyle = st.color; ctx.fill(new Path2D(strokePath(st))); }
    }
  } else if (b.type === "audio") {
    // on paper an audio block is a small speaker badge
    const r = Math.min(b.w, b.h) / 2;
    ctx.fillStyle = s.fill || "#6c4cff";
    ctx.beginPath(); ctx.arc(b.w / 2, b.h / 2, r, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = "#fff"; ctx.font = `${r}px ${FONTS.nunito.css}`; ctx.textAlign = "center"; ctx.textBaseline = "middle";
    ctx.fillText("♪", b.w / 2, b.h / 2 + r * 0.05); ctx.textAlign = "start";
  }
  ctx.restore();
}

export function drawBorder(ctx: Ctx, page: Page, rect: { x: number; y: number; w: number; h: number }, seed: string) {
  const bd = page.border;
  if (bd.style === "none") return;
  ctx.lineWidth = bd.style === "thick" ? 6 : bd.style === "rough" ? 3.5 : 2.5;
  ctx.strokeStyle = bd.color;
  ctx.lineJoin = "round";
  if (bd.style === "rough") ctx.stroke(new Path2D(roughRect(rect.x, rect.y, rect.w, rect.h, seed)));
  else { const p = new Path2D(); p.roundRect(rect.x, rect.y, rect.w, rect.h, bd.radius); ctx.stroke(p); }
}

// Draw one layer of a page at `scale` (page units -> pixels).
export function drawPage(ctx: Ctx, page: Page, blocks: Block[], W: number, H: number, scale: number, imgs: Map<string, ImageBitmap>, layer: Layer = { kind: "all" }) {
  ctx.save();
  ctx.scale(scale, scale);
  const sorted = [...blocks].sort((a, b) => a.z - b.z);
  const panels = page.layout === "comic" ? page.panelGrid || [] : [];
  if (layer.kind === "all" || layer.kind === "background") drawBackground(ctx, page.background, W, H, imgs);
  if (layer.kind === "all" || layer.kind === "panel") {
    for (const p of layer.kind === "panel" ? [layer.panel] : panels) {
      const r = panelRect(p, W, H, page.gutter);
      ctx.save();
      if (layer.kind === "panel") ctx.translate(-r.x, -r.y);
      const clip = new Path2D(); clip.roundRect(r.x, r.y, r.w, r.h, page.border.style === "rough" ? 0 : page.border.radius);
      ctx.fillStyle = "#ffffff"; ctx.fill(clip);
      ctx.clip(clip);
      for (const b of sorted) if (b.panelId === p.id) drawBlock(ctx, b, imgs);
      ctx.restore();
      if (layer.kind === "all") drawBorder(ctx, page, r, p.id);
    }
  }
  if (layer.kind === "all" || layer.kind === "free") {
    const ids = new Set(panels.map((p) => p.id));
    for (const b of sorted) if (!b.panelId || !ids.has(b.panelId)) drawBlock(ctx, b, imgs);
  }
  ctx.restore();
}

// rough share of a page covered by photos: decides JPEG vs PNG
export function photoShare(page: Page, blocks: Block[], W: number, H: number) {
  if (page.background.type === "image") return 1;
  const area = blocks.filter((b) => b.type === "image").reduce((a, b) => a + b.w * b.h, 0);
  return area / (W * H);
}
