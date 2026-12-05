// Blend math, in premultiplied alpha. This is the reference: the GLSL in render/shaders.ts implements the
// same formulas, and test/e2e checks the GPU output against these functions.
//
// A pixel is [r, g, b, a] with r, g, b already multiplied by a, all in 0..1.
import type { Blend } from "./types";

export type Px = [number, number, number, number];

export const premultiply = ([r, g, b, a]: Px): Px => [r * a, g * a, b * a, a];
export const unpremultiply = ([r, g, b, a]: Px): Px => (a > 0 ? [r / a, g / a, b / a, a] : [0, 0, 0, 0]);

/** scale a premultiplied pixel by layer opacity × matte alpha (all four channels: that is what premultiplied means) */
export const fade = (p: Px, k: number): Px => [p[0] * k, p[1] * k, p[2] * k, p[3] * k];

/**
 * Composite src onto dst.
 * normal / over:  co = cs + cd·(1−αs)
 * screen:         co = cs + cd − cs·cd
 * multiply:       co = cs·(1−αd) + cd·(1−αs) + cs·cd
 * add:            co = min(1, cs + cd)
 * Alpha is αs + αd − αs·αd for all but add, where it is min(1, αs + αd).
 */
export function blend(mode: Blend, s: Px, d: Px): Px {
  const as = s[3], ad = d[3];
  const out: Px = [0, 0, 0, 0];
  for (let i = 0; i < 3; i++) {
    const cs = s[i], cd = d[i];
    switch (mode) {
      case "normal":
      case "over": out[i] = cs + cd * (1 - as); break;
      case "screen": out[i] = cs + cd - cs * cd; break;
      case "multiply": out[i] = cs * (1 - ad) + cd * (1 - as) + cs * cd; break;
      case "add": out[i] = Math.min(1, cs + cd); break;
    }
  }
  out[3] = mode === "add" ? Math.min(1, as + ad) : as + ad - as * ad;
  return out;
}

/** composite a stack bottom-up onto transparent black */
export function flatten(layers: { px: Px; mode: Blend; opacity: number; alpha?: number }[]): Px {
  let acc: Px = [0, 0, 0, 0];
  for (const l of layers) acc = blend(l.mode, fade(l.px, l.opacity * (l.alpha ?? 1)), acc);
  return acc;
}
