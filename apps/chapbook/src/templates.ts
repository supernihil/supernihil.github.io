import { presetPanels, type GridPreset } from "./comic";
import { DEFAULT_TEXT } from "./fonts";
import type { Aspect, Background, Block, Book, BookDoc, Page, PageType, PanelBorder } from "./types";
import { PAGE_SIZE } from "./types";
import { uid } from "./util";

export type Kind = "picture" | "comic" | "journal" | "lab";
export const KINDS: { kind: Kind; aspect: Aspect; pageType: PageType; emoji: string }[] = [
  { kind: "picture", aspect: "4:3", pageType: "freeform", emoji: "🖍️" },
  { kind: "comic", aspect: "3:4", pageType: "comic", emoji: "💥" },
  { kind: "journal", aspect: "3:4", pageType: "freeform", emoji: "📓" },
  { kind: "lab", aspect: "3:4", pageType: "freeform", emoji: "🧪" },
];

const BG: Record<Kind, Background> = {
  picture: { type: "solid", color: "#fffaf0" },
  comic: { type: "solid", color: "#ffffff" },
  journal: { type: "pattern", pattern: "lines", color: "#c9d8f0", bg: "#fffdf7" },
  lab: { type: "pattern", pattern: "grid", color: "#d7e6f5", bg: "#ffffff" },
};
export const COMIC_BORDER: PanelBorder = { style: "thick", color: "#1d1b2f", radius: 6 };
const PLAIN_BORDER: PanelBorder = { style: "none", color: "#1d1b2f", radius: 0 };

export function newPage(bookId: string, index: number, kind: Kind, layout: PageType, grid: GridPreset = "4", bg?: Background): Page {
  return {
    id: uid(), bookId, index, layout, background: bg ?? BG[kind],
    panelGrid: layout === "comic" ? presetPanels(grid) : null,
    gutter: layout === "comic" ? 16 : 0,
    border: layout === "comic" ? COMIC_BORDER : PLAIN_BORDER,
  };
}

export function textBlock(pageId: string, x: number, y: number, w: number, h: number, text: string, style = {}): Block {
  return { id: uid(), pageId, panelId: null, type: "text", x, y, w, h, rotation: 0, z: 1, styleJson: { ...DEFAULT_TEXT, ...style }, contentJson: { text }, clipped: false };
}

export function createBook(opts: { title: string; author: string; language: string; kind: Kind; aspect: Aspect; grid: GridPreset; pages: number }): BookDoc {
  const now = Date.now(), id = uid();
  const { kind } = opts;
  const pageType: PageType = kind === "comic" ? "comic" : "freeform";
  const cover = newPage(id, -1, kind, "freeform", "1", kind === "comic" ? { type: "gradient", from: "#ffde59", to: "#ff7a59", angle: 160 } : { type: "gradient", from: "#a7f0ff", to: "#c8b6ff", angle: 160 });
  const { w: W, h: H } = PAGE_SIZE[opts.aspect];
  const blocks: Block[] = [
    textBlock(cover.id, W * 0.08, H * 0.32, W * 0.84, H * 0.22, opts.title, { size: Math.round(Math.min(W, H) / 9), weight: 900, align: "center", font: kind === "comic" ? "bangers" : "nunito", outline: kind === "comic" ? "#ffffff" : null }),
    textBlock(cover.id, W * 0.1, H * 0.6, W * 0.8, H * 0.1, opts.author, { size: Math.round(Math.min(W, H) / 22), weight: 700, align: "center" }),
  ];
  const pages = [cover, ...Array.from({ length: opts.pages }, (_, i) => newPage(id, i, kind, pageType, opts.grid))];
  const book: Book = {
    id, title: opts.title, author: opts.author, language: opts.language, aspect: opts.aspect, pageType,
    coverJson: { pageId: cover.id }, createdAt: now, updatedAt: now, lastSavedAt: 0, lastOpenedAt: now, bytes: 0,
  };
  return { book, pages, blocks };
}
