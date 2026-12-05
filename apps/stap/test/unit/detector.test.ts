import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { calibrate, cents, Detector, FFT, HOP, yin } from "../../src/audio/detector-core";

function readWav(name: string) {
  const b = readFileSync(new URL(`../fixtures/${name}`, import.meta.url));
  const sr = b.readUInt32LE(24), n = b.readUInt32LE(40) / 2;
  const x = new Float32Array(n);
  for (let i = 0; i < n; i++) x[i] = b.readInt16LE(44 + i * 2) / 32768;
  return { x, sr };
}
function run(det: Detector, x: Float32Array, sr: number) {
  const fires: number[] = [];
  for (let i = 0; i + HOP <= x.length; i += HOP) if (det.push(x.subarray(i, i + HOP)).fire) fires.push((i + HOP) / sr);
  return fires;
}

describe("dsp", () => {
  it("fft finds a sine in the right bin", () => {
    const f = new FFT(64), re = new Float32Array(64), im = new Float32Array(64);
    for (let i = 0; i < 64; i++) re[i] = Math.sin((2 * Math.PI * 5 * i) / 64);
    f.run(re, im);
    const mags = Array.from(re, (r, i) => Math.hypot(r, im[i]));
    expect(mags.indexOf(Math.max(...mags.slice(0, 32)))).toBe(5);
  });
  it("yin measures pitch within a few cents", () => {
    const sr = 48000, x = new Float32Array(1024);
    for (const f of [220, 440, 880, 1500]) {
      for (let i = 0; i < x.length; i++) x[i] = Math.sin((2 * Math.PI * f * i) / sr);
      expect(Math.abs(cents(yin(x, sr), f))).toBeLessThan(5);
    }
  });
});

describe("sound shutter (synthetic WAV fixtures)", () => {
  const takes = ["clap-take1.wav", "clap-take2.wav", "clap-take3.wav"].map(readWav);
  const sr = takes[0].sr;
  const fp = calibrate(takes.map((t) => t.x), sr, "shape");

  it("calibration makes a unit-length 24-band fingerprint", () => {
    expect(fp.bands).toHaveLength(24);
    expect(Math.hypot(...fp.bands)).toBeCloseTo(1, 4);
    expect(fp.level).toBeGreaterThan(0.01);
  });
  it("fires on claps, ignores knocks, respects the refractory time", () => {
    const { x } = readWav("session-claps-knocks.wav");
    const fires = run(new Detector(fp), x, sr);
    // claps at 1.0, 2.0, (2.4 suppressed: refractory), 4.5; knocks at 3.0 and 3.6 ignored
    expect(fires.length).toBe(3);
    expect(fires[0]).toBeGreaterThan(1.0); expect(fires[0]).toBeLessThan(1.06);
    expect(fires[1]).toBeGreaterThan(2.0); expect(fires[1]).toBeLessThan(2.06);
    expect(fires[2]).toBeGreaterThan(4.5); expect(fires[2]).toBeLessThan(4.56);
  });
  it("hold() mutes it (no self-trigger from the shutter sound)", () => {
    const { x } = readWav("session-claps-knocks.wav");
    const d = new Detector(fp);
    d.hold(4300);
    expect(run(d, x, sr).length).toBe(1);
  });
  it("a higher threshold rejects more", () => {
    const { x } = readWav("session-claps-knocks.wav");
    expect(run(new Detector(fp, { threshold: 0.999, refractoryMs: 750, centsTolerance: 30 }), x, sr).length).toBe(0);
  });
  it("tone mode fires on the calibrated pitch within ±30 cents only", () => {
    const w = readWav("whistle-880.wav");
    const tfp = calibrate([w.x, w.x, w.x], w.sr, "tone");
    expect(Math.abs(cents(tfp.pitch, 880))).toBeLessThan(5);
    const { x } = readWav("session-tones.wav");
    const fires = run(new Detector(tfp), x, w.sr);
    // 880 Hz at 0.5 s and 890 Hz (+20 cents) at 3.5 s; not 1000 Hz at 2 s
    expect(fires.length).toBe(2);
    expect(fires[0]).toBeLessThan(0.6);
    expect(fires[1]).toBeGreaterThan(3.5); expect(fires[1]).toBeLessThan(3.6);
  });
});
