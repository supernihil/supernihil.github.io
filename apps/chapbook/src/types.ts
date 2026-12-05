// Data model. Everything lives in IndexedDB; a .chapbook file is the same rows in a zip.

export type Aspect = "a5" | "4:3" | "3:4" | "1:1";
export type PageType = "freeform" | "comic";

export const PAGE_SIZE: Record<Aspect, { w: number; h: number }> = {
  // A5 portrait (148 × 210 mm), the standard book: same proportions, in page units
  "a5": { w: 740, h: 1050 },
  "4:3": { w: 1024, h: 768 },
  "3:4": { w: 768, h: 1024 },
  "1:1": { w: 900, h: 900 },
};
// real paper size in PDF points (1/72 inch) for formats that have one
export const PAPER: Partial<Record<Aspect, { w: number; h: number }>> = {
  "a5": { w: 419.53, h: 595.28 },
};

export interface Book {
  id: string;
  title: string;
  author: string;
  language: string;          // BCP 47, used for narration
  aspect: Aspect;
  pageType: PageType;
  coverJson: { pageId: string };   // the cover is a page (index -1) built with the same blocks
  createdAt: number;
  updatedAt: number;
  lastSavedAt: number;
  lastOpenedAt?: number;
  bytes: number;
}

export type Background =
  | { type: "solid"; color: string }
  | { type: "gradient"; from: string; to: string; angle: number }
  | { type: "image"; assetId: string; fit: "cover" | "contain" }
  | { type: "pattern"; pattern: "dots" | "grid" | "lines" | "stripes" | "checks"; color: string; bg: string };

// A panel is a rectangle on the unit square (0..1). Gutters and margins are applied when drawing,
// so the gutter can change without touching the panels.
export interface Panel { id: string; x: number; y: number; w: number; h: number }
export type BorderStyle = "none" | "thin" | "thick" | "rough";
export interface PanelBorder { style: BorderStyle; color: string; radius: number }

export interface Page {
  id: string;
  bookId: string;
  index: number;             // -1 = cover
  layout: PageType;
  background: Background;
  panelGrid: Panel[] | null;
  gutter: number;            // 0..40
  border: PanelBorder;
  narration?: string;        // text read aloud for this page
}

export type BlockType = "text" | "shape" | "image" | "pen" | "audio";
export type ShapeKind = "rect" | "ellipse" | "line" | "arrow" | "speech" | "thought" | "starburst";
export type FontKey = "nunito" | "lora" | "hand" | "bangers" | "dyslexic" | "mono";

export interface TextStyle {
  font: FontKey; size: number; weight: 400 | 700 | 900; color: string;
  highlight: string | null; align: "left" | "center" | "right"; outline: string | null; italic?: boolean;
}

export interface BlockStyle extends Partial<TextStyle> {
  fill?: string; stroke?: string; strokeWidth?: number;   // shapes
  radius?: number; borderWidth?: number; borderColor?: string;   // images
  opacity?: number;
  locked?: boolean;
  groupId?: string | null;
  link?: string | null;
}

export interface Stroke { points: [number, number, number][]; color: string; size: number; dashed?: boolean }

export interface BlockContent {
  text?: string;                       // text, and the words inside bubbles
  shape?: ShapeKind;
  tail?: { x: number; y: number };     // speech/thought bubble tail tip, 0..1 of the block box (may be outside)
  assetId?: string;                    // image, audio
  crop?: { l: number; t: number; r: number; b: number };   // image crop insets, 0..0.45 each
  strokes?: Stroke[];                  // pen, in block-local units
  trim?: { start: number; end: number };   // audio, ms
}

export interface Block {
  id: string;
  pageId: string;
  panelId: string | null;
  type: BlockType;
  x: number; y: number; w: number; h: number;
  rotation: number;
  z: number;
  styleJson: BlockStyle;
  contentJson: BlockContent;
  clipped: boolean;
}

export type AssetKind = "image" | "audio";
export interface Asset {
  id: string;
  bookId: string;
  kind: AssetKind;
  blob: Blob;
  mime: string;
  altText: string;
  bytes: number;
  w: number; h: number;
  durationMs: number;
  capturedAt?: number;
}

export interface BookDoc { book: Book; pages: Page[]; blocks: Block[] }
