import "@fontsource/nunito/400.css";
import "@fontsource/nunito/700.css";
import "@fontsource/nunito/900.css";
import "@fontsource/lora/400.css";
import "@fontsource/lora/700.css";
import "@fontsource/patrick-hand/400.css";
import "@fontsource/bangers/400.css";
import "@fontsource/opendyslexic/400.css";
import "@fontsource/opendyslexic/700.css";
import type { FontKey, TextStyle } from "./types";

export const FONTS: Record<FontKey, { label: string; css: string }> = {
  nunito: { label: "Nunito", css: "Nunito, system-ui, sans-serif" },
  lora: { label: "Lora", css: "Lora, Georgia, serif" },
  hand: { label: "Patrick Hand", css: "'Patrick Hand', 'Comic Sans MS', cursive" },
  bangers: { label: "Bangers", css: "Bangers, Impact, sans-serif" },
  dyslexic: { label: "OpenDyslexic", css: "OpenDyslexic, 'Comic Sans MS', sans-serif" },
  mono: { label: "Mono", css: "ui-monospace, Menlo, Consolas, monospace" },
};

export const LINE_HEIGHT = 1.25;
export const TEXT_PAD = 8;

export const DEFAULT_TEXT: TextStyle = { font: "nunito", size: 36, weight: 700, color: "#1d1b2f", highlight: null, align: "left", outline: null };
export const SFX_TEXT: TextStyle = { font: "bangers", size: 64, weight: 400, color: "#ff3d2e", highlight: null, align: "center", outline: "#1d1b2f" };

export function cssFont(s: Partial<TextStyle>, scale = 1) {
  const f = FONTS[s.font || "nunito"] || FONTS.nunito;
  const weight = s.font === "bangers" || s.font === "hand" ? 400 : s.weight || 400;
  return `${s.italic ? "italic " : ""}${weight} ${(s.size || 36) * scale}px ${f.css}`;
}

export async function fontsReady() {
  try { await document.fonts.ready; } catch {}
}

// Wrap text to lines the way the DOM does (pre-wrap, break long words), for the canvas renderer.
export function wrapLines(ctx: CanvasRenderingContext2D, text: string, maxW: number) {
  const out: string[] = [];
  for (const para of text.split("\n")) {
    const words = para.split(/(\s+)/);
    let line = "";
    for (const w of words) {
      const test = line + w;
      if (ctx.measureText(test).width <= maxW || !line.trim()) {
        if (ctx.measureText(test).width > maxW && !line.trim()) {
          // a single word longer than the line: break it by characters
          let chunk = "";
          for (const ch of w) {
            if (ctx.measureText(chunk + ch).width > maxW && chunk) { out.push(chunk); chunk = ""; }
            chunk += ch;
          }
          line = chunk;
        } else line = test;
      } else { out.push(line.trimEnd()); line = w.trimStart(); }
    }
    out.push(line);
  }
  return out;
}
