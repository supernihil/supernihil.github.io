// PDF export, fully in the browser with pdf-lib. Each page is rasterised offscreen (capped long
// edge), embedded, and its canvas released before the next page. Comic panels are drawn as vector
// rectangles with real white gutters; their contents are rasterised per panel.
import { PDFDocument, rgb, type PDFPage } from "pdf-lib";
import { loadBook } from "./db";
import { fontsReady } from "./fonts";
import { panelRect } from "./comic";
import { roughRect } from "./shapes";
import { closeImages, decodeImages, drawBackground, drawPage, imageIdsOf, photoShare } from "./render";
import type { Block, BookDoc, Page } from "./types";
import { PAGE_SIZE, PAPER } from "./types";
import { dateStamp, slugify } from "./util";

export interface PdfOptions { quality: "normal" | "low" }
export const PDF_LIMIT = 100 * 1024 * 1024;

const settings = (q: PdfOptions["quality"]) => (q === "low" ? { edge: 1200, jpeg: 0.75 } : { edge: 2400, jpeg: 0.9 });

export function estimatePdfBytes(doc: BookDoc, quality: PdfOptions["quality"]) {
  const { w, h } = PAGE_SIZE[doc.book.aspect];
  const { edge } = settings(quality);
  const s = edge / Math.max(w, h), px = w * s * h * s;
  let total = 20_000;
  for (const p of doc.pages) {
    const share = photoShare(p, doc.blocks.filter((b) => b.pageId === p.id), w, h);
    total += share > 0.3 ? px * (quality === "low" ? 0.16 : 0.32) : px * 0.1;
  }
  return Math.round(total);
}

function hex(c: string) {
  const m = c.replace("#", "");
  const n = parseInt(m.length === 3 ? m.split("").map((x) => x + x).join("") : m.slice(0, 6), 16) || 0;
  return rgb(((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255);
}

function makeCanvas(w: number, h: number) {
  if (typeof OffscreenCanvas !== "undefined") return new OffscreenCanvas(w, h);
  return Object.assign(document.createElement("canvas"), { width: w, height: h });
}
async function canvasBytes(c: OffscreenCanvas | HTMLCanvasElement, type: string, q?: number) {
  const blob = c instanceof OffscreenCanvas ? await c.convertToBlob({ type, quality: q })
    : await new Promise<Blob>((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error("encode"))), type, q));
  return new Uint8Array(await blob.arrayBuffer());
}
const release = (c: OffscreenCanvas | HTMLCanvasElement) => { c.width = 0; c.height = 0; };

async function embedLayer(pdf: PDFDocument, pg: PDFPage, page: Page, blocks: Block[], W: number, H: number, scale: number, imgs: Map<string, ImageBitmap>,
  layer: Parameters<typeof drawPage>[7], box: { x: number; y: number; w: number; h: number }, jpeg: number | null) {
  const cw = Math.max(1, Math.round(box.w * scale)), ch = Math.max(1, Math.round(box.h * scale));
  const c = makeCanvas(cw, ch);
  const ctx = (c as any).getContext("2d") as CanvasRenderingContext2D;
  drawPage(ctx, page, blocks, W, H, scale, imgs, layer);
  const img = jpeg != null ? await pdf.embedJpg(await canvasBytes(c, "image/jpeg", jpeg)) : await pdf.embedPng(await canvasBytes(c, "image/png"));
  release(c);
  pg.drawImage(img, { x: box.x, y: H - box.y - box.h, width: box.w, height: box.h });
}

export async function exportPdf(bookId: string, opts: PdfOptions, onProgress: (n: number, m: number) => void, signal: AbortSignal) {
  const doc = await loadBook(bookId);
  if (!doc) throw new Error("missing book");
  await fontsReady();
  const { w: W, h: H } = PAGE_SIZE[doc.book.aspect];
  const { edge, jpeg } = settings(opts.quality);
  const scale = edge / Math.max(W, H);
  const pdf = await PDFDocument.create();
  pdf.setTitle(doc.book.title || "Chapbook");
  if (doc.book.author) pdf.setAuthor(doc.book.author);
  pdf.setCreator("Chapbook");
  pdf.setLanguage(doc.book.language);
  const pages = [...doc.pages].sort((a, b) => a.index - b.index);   // cover (-1) first
  for (const [n, page] of pages.entries()) {
    if (signal.aborted) throw new DOMException("cancelled", "AbortError");
    onProgress(n + 1, pages.length);
    const blocks = doc.blocks.filter((b) => b.pageId === page.id);
    const imgs = await decodeImages(imageIdsOf(page, blocks));
    try {
      const pg = pdf.addPage([W, H]);
      const photo = photoShare(page, blocks, W, H) > 0.3;
      const panels = page.layout === "comic" ? page.panelGrid || [] : [];
      if (!panels.length) {
        await embedLayer(pdf, pg, page, blocks, W, H, scale, imgs, { kind: "all" }, { x: 0, y: 0, w: W, h: H }, photo ? jpeg : null);
      } else {
        // background (solid colours become a vector fill; anything else is an image)
        if (page.background.type === "solid") pg.drawRectangle({ x: 0, y: 0, width: W, height: H, color: hex(page.background.color) });
        else {
          const c = makeCanvas(Math.round(W * scale), Math.round(H * scale));
          const ctx = (c as any).getContext("2d") as CanvasRenderingContext2D;
          ctx.scale(scale, scale); drawBackground(ctx, page.background, W, H, imgs);
          const img = await pdf.embedJpg(await canvasBytes(c, "image/jpeg", jpeg)); release(c);
          pg.drawImage(img, { x: 0, y: 0, width: W, height: H });
        }
        for (const p of panels) {
          const r = panelRect(p, W, H, page.gutter);
          pg.drawRectangle({ x: r.x, y: H - r.y - r.h, width: r.w, height: r.h, color: rgb(1, 1, 1) });
          if (blocks.some((b) => b.panelId === p.id)) {
            const pb = blocks.filter((b) => b.panelId === p.id);
            await embedLayer(pdf, pg, page, blocks, W, H, scale, imgs, { kind: "panel", panel: p }, r, photoShare(page, pb, r.w, r.h) > 0.3 ? jpeg : null);
          }
          const bd = page.border;
          if (bd.style !== "none") {
            const thickness = bd.style === "thick" ? 6 : bd.style === "rough" ? 3.5 : 2.5;
            if (bd.style === "rough" || bd.radius > 0) {
              const path = bd.style === "rough" ? roughRect(r.x, r.y, r.w, r.h, p.id) : roundedPath(r.x, r.y, r.w, r.h, bd.radius);
              pg.drawSvgPath(path, { x: 0, y: H, borderColor: hex(bd.color), borderWidth: thickness });
            } else pg.drawRectangle({ x: r.x, y: H - r.y - r.h, width: r.w, height: r.h, borderColor: hex(bd.color), borderWidth: thickness });
          }
        }
        const ids = new Set(panels.map((p) => p.id));
        if (blocks.some((b) => !b.panelId || !ids.has(b.panelId)))
          await embedLayer(pdf, pg, page, blocks, W, H, scale, imgs, { kind: "free" }, { x: 0, y: 0, w: W, h: H }, null);
      }
      // A5 and friends print at their true size
      const paper = PAPER[doc.book.aspect];
      if (paper) pg.scale(paper.w / W, paper.h / H);
    } finally { closeImages(imgs); }
    await new Promise((r) => setTimeout(r, 0));
  }
  if (signal.aborted) throw new DOMException("cancelled", "AbortError");
  const bytes = await pdf.save();
  return { blob: new Blob([bytes], { type: "application/pdf" }), name: `${slugify(doc.book.title)}-${dateStamp()}.pdf` };
}

function roundedPath(x: number, y: number, w: number, h: number, r: number) {
  r = Math.min(r, w / 2, h / 2);
  return `M${x + r},${y} H${x + w - r} A${r},${r} 0 0 1 ${x + w},${y + r} V${y + h - r} A${r},${r} 0 0 1 ${x + w - r},${y + h} H${x + r} A${r},${r} 0 0 1 ${x},${y + h - r} V${y + r} A${r},${r} 0 0 1 ${x + r},${y} Z`;
}
