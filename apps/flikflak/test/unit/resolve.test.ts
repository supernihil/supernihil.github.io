import { describe, expect, it } from "vitest";
import { duration, frameIndexAt, resolveAudio, resolveFrame, sourceTime } from "../../src/model/resolve";
import { newProjectState } from "../../src/storage/projects";
import type { Clip, Project } from "../../src/model/types";

function proj(): Project {
  const p = newProjectState("t", "p");
  p.frames = [1, 2, 1].map((hold, i) => ({ id: `f${i}`, file: `projects/p/frames/f${i}.jpg`, w: 1920, h: 1080, at: 0, hold }));
  return p;
}
const clip = (o: Partial<Clip>): Clip => ({ id: "c", src: { kind: "solid", color: "#000" }, start: 0, len: 0, offset: 0, speed: 1, transform: { x: 0, y: 0, scale: 1, rot: 0 }, opacity: 1, ...o });

describe("time", () => {
  it("holds expand frames", () => {
    const p = proj();
    expect([0, 1, 2, 3, 9].map((t) => frameIndexAt(p.frames, t))).toEqual([0, 1, 1, 2, 2]);
    expect(duration(p)).toBe(4);
  });
  it("source time follows offset, speed, freeze and loop", () => {
    expect(sourceTime(clip({ start: 10, len: 20, offset: 1, speed: 2 }), 16, 12)).toBeCloseTo(2);
    expect(sourceTime(clip({ start: 0, len: 20, freeze: 0.5 }), 7, 12)).toBe(0.5);
    expect(sourceTime(clip({ start: 0, len: 100, loop: true }), 30, 10, 2)).toBeCloseTo(1);
    expect(sourceTime(clip({ start: 0, len: 100 }), 30, 10, 2)).toBeLessThan(2);
  });
});

describe("resolveFrame", () => {
  it("preview and export resolve the same layers, differing only in size and files", () => {
    const p = proj();
    p.tracks[1].keyed = true;
    p.matte = { ...p.matte, mode: "chroma" };
    p.tracks.push({ id: "tx", type: "text", name: "t", blend: "screen", opacity: 0.5, hidden: false, clips: [clip({ id: "t1", src: { kind: "text", text: "Hej", font: "round", size: 80, color: "#fff" }, start: 1, len: 2, transform: { x: 100, y: -50, scale: 2, rot: 10 } })] });
    const a = resolveFrame(p, 1, { width: 854, height: 480, quality: "preview" });
    const b = resolveFrame(p, 1, { width: 1920, height: 1080, quality: "export" });
    expect(a.map((n) => [n.source.kind, n.blend, n.opacity, n.rot])).toEqual(b.map((n) => [n.source.kind, n.blend, n.opacity, n.rot]));
    expect(a.map((n) => n.source.kind)).toEqual(["solid", "image", "text"]);
    const ka = 854 / 1920;
    expect(a[2].cx).toBeCloseTo(427 + 100 * ka);
    expect(b[2].cx).toBeCloseTo(960 + 100);
    expect(a[2].scale / b[2].scale).toBeCloseTo(ka);
    // pictures: preview uses the 480p proxy, export the original
    expect((a[1].source as any).file).toBe("projects/p/cache/proxy/f1.jpg");
    expect((b[1].source as any).file).toBe("projects/p/frames/f1.jpg");
    expect(a[1].matte?.source).toBe("chroma");
    expect(a[1].matte?.key).not.toBe(b[1].matte?.key);
    // the image fills the canvas in both (cropped, never letterboxed)
    expect((a[1].source as any).w * a[1].scale).toBeCloseTo(Math.max(854 / 1920, 480 / 1080) * 1920);
    expect((b[1].source as any).w * b[1].scale).toBeCloseTo(1920);
  });
  it("is deterministic", () => {
    const p = proj();
    expect(JSON.stringify(resolveFrame(p, 2, { width: 100, height: 56, quality: "export" }))).toBe(JSON.stringify(resolveFrame(p, 2, { width: 100, height: 56, quality: "export" })));
  });
  it("inactive clips and hidden tracks are skipped", () => {
    const p = proj();
    p.tracks.push({ id: "tx", type: "text", name: "t", blend: "normal", opacity: 1, hidden: false, clips: [clip({ src: { kind: "text", text: "x", font: "round", size: 10, color: "#000" }, start: 3, len: 1 })] });
    expect(resolveFrame(p, 2, { width: 10, height: 10, quality: "preview" }).length).toBe(2);
    expect(resolveFrame(p, 3, { width: 10, height: 10, quality: "preview" }).length).toBe(3);
    p.tracks[0].hidden = true;
    expect(resolveFrame(p, 3, { width: 10, height: 10, quality: "preview" }).length).toBe(2);
  });
  it("matte key changes with params; plate diff needs a plate", () => {
    const p = proj();
    p.tracks[1].keyed = true;
    p.matte.mode = "plate";
    expect(resolveFrame(p, 0, { width: 10, height: 10, quality: "preview" })[1].matte).toBeNull();
    p.plates = [{ id: "pl", file: "projects/p/plates/pl.jpg", w: 1920, h: 1080, at: 0 }];
    const k1 = resolveFrame(p, 0, { width: 10, height: 10, quality: "preview" })[1].matte!.key;
    p.matte = { ...p.matte, params: { ...p.matte.params, plateThreshold: 0.2 } };
    const k2 = resolveFrame(p, 0, { width: 10, height: 10, quality: "preview" })[1].matte!.key;
    expect(k1).not.toBe(k2);
    expect(k1.startsWith("f0_plate_")).toBe(true);
  });
  it("onion skin ghosts the frames before the live view, fading", () => {
    const p = proj();
    const n = resolveFrame(p, 0, { width: 10, height: 10, quality: "preview", live: true, onion: { count: 2, opacity: 0.6, decay: 0.5 } });
    const ghosts = n.filter((x) => x.onion);
    expect(ghosts.map((g) => (g.source as any).file)).toEqual(["projects/p/cache/proxy/f1.jpg", "projects/p/cache/proxy/f2.jpg"]);
    // older ghost fainter, and together they cover the live picture by the chosen opacity (0.6)
    const [older, newer] = ghosts.map((g) => g.opacity);
    expect(older).toBeLessThan(newer);
    expect(1 - (1 - older) * (1 - newer)).toBeCloseTo(0.6, 4);
    expect(n.find((x) => x.source.kind === "live")).toBeTruthy();
  });
});

describe("resolveAudio", () => {
  it("places sounds at their frame, clipped to the film", () => {
    const p = proj();
    p.assets.push({ id: "a1", kind: "audio", name: "boing", file: "projects/p/audio/a1.wav", mime: "audio/wav", duration: 1 });
    p.tracks.push({ id: "au", type: "audio", name: "a", blend: "normal", opacity: 1, hidden: false, clips: [clip({ id: "s", src: { kind: "asset", id: "a1" }, start: 2, len: 0, volume: 0.5 })] });
    p.fps = 4; // film is 4 frames = 1s; sound starts at 0.5s
    const ev = resolveAudio(p);
    expect(ev).toHaveLength(1);
    expect(ev[0].when).toBe(0.5);
    expect(ev[0].duration).toBe(0.5);
    expect(ev[0].volume).toBe(0.5);
  });
});

describe("onion skin", () => {
  it("layers together cover by the chosen opacity, newest strongest", async () => {
    const { onionAlphas } = await import("../../src/model/resolve");
    for (const count of [1, 2, 5, 10]) {
      const a = onionAlphas(count, 0.45, 0.45);
      const cover = 1 - a.reduce((acc, x) => acc * (1 - x), 1);
      expect(cover).toBeCloseTo(0.45, 4);
      for (let i = 1; i < a.length; i++) expect(a[i]).toBeLessThan(a[i - 1]);
    }
    expect(onionAlphas(1, 0.45, 0.45)[0]).toBeCloseTo(0.45, 6);
    expect(onionAlphas(0, 0.45, 0.45)).toEqual([]);
  });

  it("camera pictures fill the film's shape whatever their own shape", () => {
    const p = proj();
    // a portrait film with a landscape picture (phone turned on its side) and the other way round
    for (const [pw, ph, fw, fh] of [[1080, 1920, 1920, 1080], [1920, 1080, 1080, 1920], [1080, 1080, 1920, 1080]]) {
      const q = { ...p, width: pw, height: ph, frames: p.frames.map((f) => ({ ...f, w: fw, h: fh })) };
      const opts = { width: pw / 2, height: ph / 2, quality: "export" as const };
      const n = resolveFrame(q, 0, opts).find((x) => x.key.startsWith("f:"))!;
      const w = fw * n.scale, h = fh * n.scale;
      expect(w).toBeGreaterThanOrEqual(opts.width - 0.01);
      expect(h).toBeGreaterThanOrEqual(opts.height - 0.01);
      expect(Math.min(w - opts.width, h - opts.height)).toBeCloseTo(0); // one side fits exactly, the other is cropped
      // the live view does the same with the camera's real size
      const live = resolveFrame(q, 0, { ...opts, live: true, liveSize: { w: fw, h: fh } }).find((x) => x.key === "live")!;
      expect(fw * live.scale).toBeCloseTo(w);
    }
  });
});
