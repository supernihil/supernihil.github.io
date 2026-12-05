// Matte math on the CPU. Pure functions over RGBA byte arrays, run in matte workers (a pool) so they
// never block the UI or the capture path. Alpha is Float32 0..1 while being worked on, bytes when stored.
import type { MatteParams } from "../model/types";

export interface Img { data: Uint8ClampedArray | Uint8Array; w: number; h: number }

export const smoothstep = (a: number, b: number, x: number) => {
  if (b <= a) return x < a ? 0 : 1;
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

export function hexRgb(hex: string): [number, number, number] {
  const n = parseInt(hex.replace("#", "").slice(0, 6), 16) || 0;
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
/** BT.601 chroma, in 0..1 units (each roughly −0.5..0.5) */
export const cb = (r: number, g: number, b: number) => (-0.168736 * r - 0.331264 * g + 0.5 * b) / 255;
export const cr = (r: number, g: number, b: number) => (0.5 * r - 0.418688 * g - 0.081312 * b) / 255;

/** chroma key: distance from the key colour in the CbCr plane, soft-thresholded */
export function chromaAlpha(img: Img, keyColor: string, tolerance: number, softness: number): Float32Array {
  const [kr, kg, kb] = hexRgb(keyColor);
  const kcb = cb(kr, kg, kb), kcr = cr(kr, kg, kb);
  const n = img.w * img.h, d = img.data, out = new Float32Array(n);
  for (let i = 0, j = 0; i < n; i++, j += 4) {
    const r = d[j], g = d[j + 1], b = d[j + 2];
    const dc = Math.hypot(cb(r, g, b) - kcb, cr(r, g, b) - kcr);
    // very dark and very bright pixels carry little chroma: keep them as foreground
    const y = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
    const lumaGuard = y < 0.06 || y > 0.97 ? 1 : 0;
    out[i] = Math.max(lumaGuard, smoothstep(tolerance, tolerance + softness, dc));
  }
  return out;
}

/** plate difference: how far each pixel is from the empty set, after a light 3×3 blur against sensor noise */
export function plateAlpha(img: Img, plate: Img, threshold: number, softness: number): Float32Array {
  if (img.w !== plate.w || img.h !== plate.h) throw new Error("plate size differs from frame");
  const n = img.w * img.h, a = img.data, b = plate.data;
  const diff = new Float32Array(n);
  for (let i = 0, j = 0; i < n; i++, j += 4) {
    const dr = a[j] - b[j], dg = a[j + 1] - b[j + 1], db = a[j + 2] - b[j + 2];
    // weight luma less than chroma: shadows and exposure flicker change luma most
    const dy = 0.299 * dr + 0.587 * dg + 0.114 * db;
    const dcb = -0.168736 * dr - 0.331264 * dg + 0.5 * db, dcr = 0.5 * dr - 0.418688 * dg - 0.081312 * db;
    diff[i] = Math.sqrt(0.5 * dy * dy + 2 * (dcb * dcb + dcr * dcr)) / 255;
  }
  const sm = boxBlur(diff, img.w, img.h, 1);
  for (let i = 0; i < n; i++) sm[i] = smoothstep(threshold, threshold + softness, sm[i]);
  return sm;
}

/** separable box blur with running sums: O(n) for any radius */
export function boxBlur(src: Float32Array, w: number, h: number, r: number): Float32Array {
  if (r <= 0) return src.slice();
  const tmp = new Float32Array(src.length), out = new Float32Array(src.length);
  for (let y = 0; y < h; y++) {
    const row = y * w;
    let acc = 0;
    for (let x = -r; x <= r; x++) acc += src[row + Math.min(w - 1, Math.max(0, x))];
    for (let x = 0; x < w; x++) {
      tmp[row + x] = acc / (2 * r + 1);
      acc += src[row + Math.min(w - 1, x + r + 1)] - src[row + Math.max(0, x - r)];
    }
  }
  for (let x = 0; x < w; x++) {
    let acc = 0;
    for (let y = -r; y <= r; y++) acc += tmp[Math.min(h - 1, Math.max(0, y)) * w + x];
    for (let y = 0; y < h; y++) {
      out[y * w + x] = acc / (2 * r + 1);
      acc += tmp[Math.min(h - 1, y + r + 1) * w + x] - tmp[Math.max(0, y - r) * w + x];
    }
  }
  return out;
}

/** grey-scale erosion (min filter), separable, square window */
export function erode(src: Float32Array, w: number, h: number, r: number): Float32Array {
  if (r <= 0) return src;
  const tmp = new Float32Array(src.length), out = new Float32Array(src.length);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let m = 1;
    for (let k = Math.max(0, x - r); k <= Math.min(w - 1, x + r); k++) { const v = src[y * w + k]; if (v < m) m = v; }
    tmp[y * w + x] = m;
  }
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let m = 1;
    for (let k = Math.max(0, y - r); k <= Math.min(h - 1, y + r); k++) { const v = tmp[k * w + x]; if (v < m) m = v; }
    out[y * w + x] = m;
  }
  return out;
}

export function luma(img: Img): Float32Array {
  const n = img.w * img.h, d = img.data, out = new Float32Array(n);
  for (let i = 0, j = 0; i < n; i++, j += 4) out[i] = (0.299 * d[j] + 0.587 * d[j + 1] + 0.114 * d[j + 2]) / 255;
  return out;
}

/**
 * Guided filter (He, Sun, Tang): edge-aware smoothing of the alpha using luma as the guide.
 * Makes the matte follow real edges (hair, fuzz) instead of the blocky threshold.
 */
export function guidedFilter(I: Float32Array, p: Float32Array, w: number, h: number, r: number, eps: number): Float32Array {
  const n = I.length;
  const Ip = new Float32Array(n), II = new Float32Array(n);
  for (let i = 0; i < n; i++) { Ip[i] = I[i] * p[i]; II[i] = I[i] * I[i]; }
  const mI = boxBlur(I, w, h, r), mp = boxBlur(p, w, h, r), mIp = boxBlur(Ip, w, h, r), mII = boxBlur(II, w, h, r);
  const a = new Float32Array(n), b = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const cov = mIp[i] - mI[i] * mp[i], v = mII[i] - mI[i] * mI[i];
    a[i] = cov / (v + eps);
    b[i] = mp[i] - a[i] * mI[i];
  }
  const ma = boxBlur(a, w, h, r), mb = boxBlur(b, w, h, r);
  const q = new Float32Array(n);
  for (let i = 0; i < n; i++) q[i] = Math.min(1, Math.max(0, ma[i] * I[i] + mb[i]));
  return q;
}

/** erode, refine against the picture, feather, then quantise. Radii are given at 1080p and scaled to this size. */
export function refine(alpha: Float32Array, img: Img, q: MatteParams, iterations = 1): Uint8Array {
  const k = Math.max(img.w, img.h) / 1920;
  let a = erode(alpha, img.w, img.h, Math.round(q.erode * k));
  if (q.refine) {
    const I = luma(img);
    const r = Math.max(2, Math.round(6 * k));
    for (let i = 0; i < iterations; i++) a = guidedFilter(I, a, img.w, img.h, r, 1e-3);
  }
  const f = Math.round(q.feather * k);
  if (f > 0) a = boxBlur(a, img.w, img.h, f);
  const out = new Uint8Array(a.length);
  for (let i = 0; i < a.length; i++) out[i] = Math.round(Math.min(1, Math.max(0, a[i])) * 255);
  return out;
}

/** per-pixel median of up to 5 plates: removes anything that was only in some of them (a hand, a shadow) */
export function medianStack(plates: Img[]): Uint8ClampedArray {
  const { w, h } = plates[0];
  const out = new Uint8ClampedArray(w * h * 4);
  const v = new Array<number>(plates.length);
  for (let j = 0; j < w * h * 4; j++) {
    if ((j & 3) === 3) { out[j] = 255; continue; }
    for (let k = 0; k < plates.length; k++) v[k] = plates[k].data[j];
    v.sort((a, b) => a - b);
    const m = v.length >> 1;
    out[j] = v.length % 2 ? v[m] : (v[m - 1] + v[m]) >> 1;
  }
  return out;
}

/**
 * Temporal smoothing for stateless (ML) mattes: blend with the previous frame's alpha only where the picture
 * did not change, so still areas stop flickering but moving parts follow immediately.
 */
export function temporalEma(alpha: Float32Array, prevAlpha: Float32Array | null, img: Img, prevImg: Img | null, k = 0.6): Float32Array {
  if (!prevAlpha || !prevImg || prevImg.w !== img.w || prevImg.h !== img.h) return alpha;
  const out = new Float32Array(alpha.length);
  for (let i = 0, j = 0; i < alpha.length; i++, j += 4) {
    const d = (Math.abs(img.data[j] - prevImg.data[j]) + Math.abs(img.data[j + 1] - prevImg.data[j + 1]) + Math.abs(img.data[j + 2] - prevImg.data[j + 2])) / 765;
    const gate = smoothstep(0.02, 0.08, d); // 0 = unchanged → smooth, 1 = moved → take the new value
    const kk = k * (1 - gate);
    out[i] = kk * prevAlpha[i] + (1 - kk) * alpha[i];
  }
  return out;
}
