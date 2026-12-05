import { describe, expect, it } from "vitest";
import { boxBlur, chromaAlpha, erode, guidedFilter, luma, medianStack, plateAlpha, refine, temporalEma, type Img } from "../../src/matte/core";
import { decide } from "../../src/matte/auto";
import { DEFAULT_MATTE } from "../../src/model/types";

/** a w×h picture: backdrop colour everywhere, a puppet-coloured disc in the middle */
function scene(w: number, h: number, bg: number[], fg: number[], radius = 0.25, noise = 0, seed = 1): Img {
  const data = new Uint8ClampedArray(w * h * 4);
  let s = seed;
  const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647 - 0.5) * 2 * noise;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const inside = Math.hypot(x - w / 2, y - h / 2) < radius * Math.min(w, h);
    const c = inside ? fg : bg, j = (y * w + x) * 4;
    data[j] = c[0] + rnd(); data[j + 1] = c[1] + rnd(); data[j + 2] = c[2] + rnd(); data[j + 3] = 255;
  }
  return { data, w, h };
}
const at = (a: ArrayLike<number>, img: Img, x: number, y: number) => a[y * img.w + x];

describe("chroma key", () => {
  it("keys the green out and keeps the puppet", () => {
    const img = scene(64, 48, [20, 180, 60], [200, 120, 90], 0.25, 6);
    const a = chromaAlpha(img, "#14b43c", 0.14, 0.1);
    expect(at(a, img, 2, 2)).toBe(0);
    expect(at(a, img, 32, 24)).toBe(1);
  });
  it("gives fractional alpha in the soft zone", () => {
    const img: Img = { data: new Uint8ClampedArray([90, 160, 90, 255]), w: 1, h: 1 };
    const a = chromaAlpha(img, "#00b140", 0.1, 0.3)[0];
    expect(a).toBeGreaterThan(0);
    expect(a).toBeLessThan(1);
  });
  it("keeps near-black and near-white pixels (no chroma to judge)", () => {
    const img: Img = { data: new Uint8ClampedArray([5, 8, 5, 255, 250, 252, 250, 255]), w: 2, h: 1 };
    expect(Array.from(chromaAlpha(img, "#00b140", 0.5, 0.1))).toEqual([1, 1]);
  });
});

describe("plate diff", () => {
  it("finds what is not in the plate, ignoring sensor noise", () => {
    const plate = scene(64, 48, [120, 110, 100], [120, 110, 100], 0.25, 4, 1);
    const frame = scene(64, 48, [120, 110, 100], [200, 60, 60], 0.25, 4, 2);
    const a = plateAlpha(frame, plate, DEFAULT_MATTE.plateThreshold, DEFAULT_MATTE.plateSoftness);
    expect(at(a, frame, 3, 3)).toBe(0);
    expect(at(a, frame, 32, 24)).toBe(1);
  });
});

describe("filters", () => {
  it("box blur preserves a constant and averages a step", () => {
    const c = new Float32Array(25).fill(0.5);
    expect(Array.from(boxBlur(c, 5, 5, 2)).every((v) => Math.abs(v - 0.5) < 1e-6)).toBe(true);
    const s = new Float32Array([0, 0, 1, 1]);
    expect(boxBlur(s, 4, 1, 1)[1]).toBeCloseTo(1 / 3);
  });
  it("erode shrinks the foreground by r", () => {
    const a = new Float32Array(9 * 9);
    for (let y = 2; y < 7; y++) for (let x = 2; x < 7; x++) a[y * 9 + x] = 1;
    const e = erode(a, 9, 9, 1);
    expect(e[2 * 9 + 2]).toBe(0);
    expect(e[3 * 9 + 3]).toBe(1);
    expect(Array.from(e).filter((v) => v === 1).length).toBe(9);
  });
  it("guided filter keeps a hard edge where the picture has one", () => {
    const img = scene(32, 32, [0, 0, 0], [255, 255, 255], 0.3);
    const p = luma(img); // alpha equal to the guide
    const q = guidedFilter(luma(img), p, 32, 32, 3, 1e-4);
    expect(q[16 * 32 + 16]).toBeGreaterThan(0.95);
    expect(q[1 * 32 + 1]).toBeLessThan(0.05);
  });
  it("refine produces bytes and keeps the subject", () => {
    const img = scene(64, 48, [20, 180, 60], [200, 120, 90]);
    const out = refine(chromaAlpha(img, "#14b43c", 0.14, 0.1), img, DEFAULT_MATTE);
    expect(out).toBeInstanceOf(Uint8Array);
    expect(out[24 * 64 + 32]).toBe(255);
    expect(out[0]).toBe(0);
  });
  it("median of plates removes a hand that is in only one of them", () => {
    const clean = scene(8, 8, [100, 100, 100], [100, 100, 100]);
    const hand = scene(8, 8, [100, 100, 100], [230, 180, 150], 0.4);
    const m = medianStack([clean, hand, clean]);
    expect(Array.from(m.slice((4 * 8 + 4) * 4, (4 * 8 + 4) * 4 + 4))).toEqual([100, 100, 100, 255]);
  });
  it("temporal EMA smooths still areas only", () => {
    const img = scene(4, 1, [10, 10, 10], [10, 10, 10]);
    const moved: Img = { data: img.data.slice(), w: 4, h: 1 };
    moved.data[0] = 250; // pixel 0 changed
    const out = temporalEma(new Float32Array([1, 1, 1, 1]), new Float32Array([0, 0, 0, 0]), moved, img, 0.6);
    expect(out[0]).toBe(1);
    expect(out[1]).toBeCloseTo(0.4);
  });
});

describe("auto selection", () => {
  it("green screen → chroma, with the screen colour", () => {
    const d = decide(scene(80, 60, [30, 170, 70], [210, 120, 90], 0.25, 5), false);
    expect(d.source).toBe("chroma");
    expect(d.keyColor).toMatch(/^#/);
  });
  it("blue screen → chroma", () => expect(decide(scene(80, 60, [30, 60, 200], [220, 200, 60]), true).source).toBe("chroma"));
  it("ordinary set with a plate → plate", () => expect(decide(scene(80, 60, [140, 120, 100], [60, 60, 200]), true).source).toBe("plate"));
  it("ordinary set without a plate → ml", () => expect(decide(scene(80, 60, [140, 120, 100], [60, 60, 200]), false).source).toBe("ml"));
  it("green subject on a grey set is not mistaken for a screen", () => {
    expect(decide(scene(80, 60, [128, 128, 128], [30, 170, 70], 0.2), true).source).toBe("plate");
  });
});
