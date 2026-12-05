// Picks a matte source for a frame, and says why. The decision is journaled (project.matte.decided) and shown
// in the background panel, where it can always be overridden.
//
// 1. Look for a dominant green or blue cluster with low spread (a screen or painted backdrop).
// 2. If there is one, trial-key it and check the alpha along the picture border: a clean key is bimodal there
//    (almost all 0 or 1, mostly 0 since the border is backdrop). Bimodal → chroma.
// 3. Otherwise a clean plate if there is one, otherwise machine-learning matting.
import type { MatteSource } from "../model/types";
import { chromaAlpha, type Img } from "./core";

export interface AutoDecision { source: MatteSource; why: string; keyColor?: string }

function hsv(r: number, g: number, b: number) {
  const max = Math.max(r, g, b), min = Math.min(r, g, b), d = max - min;
  let h = 0;
  if (d > 0) {
    if (max === r) h = ((g - b) / d) % 6;
    else if (max === g) h = (b - r) / d + 2;
    else h = (r - g) / d + 4;
    h *= 60;
    if (h < 0) h += 360;
  }
  return { h, s: max ? d / max : 0, v: max / 255 };
}

const hex = (r: number, g: number, b: number) => "#" + [r, g, b].map((x) => Math.round(x).toString(16).padStart(2, "0")).join("");

/** dominant screen colour, if the picture has one */
export function findScreen(img: Img): { color: string; share: number; spread: number; hue: "green" | "blue" } | null {
  const n = img.w * img.h, d = img.data;
  const acc = { green: [0, 0, 0, 0, 0, 0], blue: [0, 0, 0, 0, 0, 0] }; // count, r, g, b, sum of h, sum of h²
  for (let i = 0, j = 0; i < n; i++, j += 4) {
    const { h, s, v } = hsv(d[j], d[j + 1], d[j + 2]);
    if (s < 0.3 || v < 0.15) continue;
    const k = h >= 75 && h <= 165 ? "green" : h >= 185 && h <= 255 ? "blue" : null;
    if (!k) continue;
    const a = acc[k];
    a[0]++; a[1] += d[j]; a[2] += d[j + 1]; a[3] += d[j + 2]; a[4] += h; a[5] += h * h;
  }
  const best = acc.green[0] >= acc.blue[0] ? "green" : "blue";
  const a = acc[best];
  const share = a[0] / n;
  if (share < 0.2) return null;
  const mean = a[4] / a[0];
  const spread = Math.sqrt(Math.max(0, a[5] / a[0] - mean * mean)); // hue standard deviation, degrees
  return { color: hex(a[1] / a[0], a[2] / a[0], a[3] / a[0]), share, spread, hue: best };
}

/** share of border pixels that are clearly in or out (bimodality), and the share that are out */
export function borderBimodality(alpha: Float32Array, w: number, h: number) {
  const bw = Math.max(1, Math.round(w * 0.08)), bh = Math.max(1, Math.round(h * 0.08));
  let total = 0, clear = 0, out = 0;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    if (x >= bw && x < w - bw && y >= bh && y < h - bh) continue;
    const a = alpha[y * w + x];
    total++;
    if (a < 0.1) { clear++; out++; } else if (a > 0.9) clear++;
  }
  return { bimodal: clear / total, out: out / total };
}

export function decide(img: Img, hasPlate: boolean, tolerance = 0.14, softness = 0.1): AutoDecision {
  const scr = findScreen(img);
  if (scr && scr.spread < 18) {
    const alpha = chromaAlpha(img, scr.color, tolerance, softness);
    const b = borderBimodality(alpha, img.w, img.h);
    if (b.bimodal > 0.9 && b.out > 0.5) {
      return { source: "chroma", keyColor: scr.color, why: `${scr.hue} screen ${Math.round(scr.share * 100)}%, edge ${Math.round(b.bimodal * 100)}% clean` };
    }
    if (hasPlate) return { source: "plate", why: `${scr.hue} found but key is not clean at the edge (${Math.round(b.bimodal * 100)}%); clean plate exists` };
    return { source: "ml", why: `${scr.hue} found but key is not clean at the edge (${Math.round(b.bimodal * 100)}%); no clean plate` };
  }
  if (hasPlate) return { source: "plate", why: scr ? `colour backdrop too uneven (${Math.round(scr.spread)}°); clean plate exists` : "no green or blue backdrop; clean plate exists" };
  return { source: "ml", why: "no green or blue backdrop and no clean plate" };
}
