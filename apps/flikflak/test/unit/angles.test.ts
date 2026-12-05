import { describe, expect, it } from "vitest";
import { anglesOf, cutAt, cutList, resolveFrame, shotAt } from "../../src/model/resolve";
import { reclaimable } from "../../src/storage/projects";
import { newProjectState } from "../../src/storage/projects";
import type { Project } from "../../src/model/types";

// four moments shot by two cameras; camera B missed the third
function proj(): Project {
  const p = newProjectState("t", "p");
  p.angles = [{ id: "A", name: "A", from: { kind: "here" } }, { id: "B", name: "B", from: { kind: "peer", peer: "k" } }];
  p.frames = [0, 1, 2, 3].map((i) => ({
    id: `f${i}`, file: `projects/p/frames/f${i}.jpg`, w: 1920, h: 1080, at: i, hold: 2,
    ...(i === 2 ? {} : { shots: { B: { file: `projects/p/frames/b${i}.jpg`, w: 1080, h: 1920, at: i } } }),
  }));
  return p;
}
const cam = (p: Project, t: number, o = {}) => resolveFrame(p, t, { width: 1920, height: 1080, quality: "export", ...o }).filter((n) => n.source.kind === "image");
const file = (n: any) => n.source.file.split("/").pop();

describe("angles", () => {
  it("a film from before angles has one", () => {
    const p = newProjectState("t", "p");
    expect(anglesOf(p).map((a) => a.id)).toEqual(["main"]);
    expect(cutAt(p, 5).angle).toBe("main");
  });
  it("an angle that missed a moment holds its last picture", () => {
    const p = proj();
    expect(shotAt(p, 2, "B")!.file).toMatch(/b1/);
    expect(shotAt(p, 2, "A")!.file).toMatch(/f2/);
    const q = proj(); delete q.frames[0].shots; delete q.frames[1].shots;
    expect(shotAt(q, 0, "B")!.file).toMatch(/b3/); // nothing before: the first one after
  });
  it("the angle option shows one camera all the way; its pictures fill the film", () => {
    const p = proj();
    const n = cam(p, 2, { angle: "B" });
    expect(n.map(file)).toEqual(["b1.jpg"]);
    expect(n[0].scale).toBeCloseTo(1920 / 1080); // a portrait picture filling a landscape film
  });
  it("onion ghosts come from the angle being looked at", () => {
    const p = proj();
    const n = resolveFrame(p, 6, { width: 1920, height: 1080, quality: "preview", angle: "B", onion: { count: 2, opacity: 0.4, decay: 0.3 } }).filter((x) => x.onion);
    expect(n.map(file)).toEqual(["b1.jpg"]); // frame 2 has no B picture: no ghost for it
  });
});

describe("the final cut", () => {
  it("follows the cut points in film order, ignoring ones whose frame or angle is gone", () => {
    const p = proj();
    p.cut = [
      { id: "c2", frame: "f3", angle: "A", transition: "cut", len: 4 },
      { id: "c1", frame: "f1", angle: "B", transition: "cut", len: 4 },
      { id: "x", frame: "gone", angle: "B", transition: "cut", len: 4 },
      { id: "y", frame: "f2", angle: "nobody", transition: "cut", len: 4 },
    ];
    expect([0, 1, 2, 3, 4, 5, 6, 7].map((t) => cutAt(p, t).angle)).toEqual(["A", "A", "B", "B", "B", "B", "A", "A"]);
    expect(cam(p, 2).map(file)).toEqual(["b1.jpg"]);
    expect(cam(p, 4).map(file)).toEqual(["b1.jpg"]); // B held through the moment it missed
    expect(cutList(p).map((c) => c.from)).toEqual(["A", "B"]);
  });
  it("a cut to the angle already showing is no cut", () => {
    const p = proj();
    p.cut = [{ id: "c", frame: "f1", angle: "A", transition: "crossfade", len: 4 }];
    expect(cutList(p)).toEqual([]);
    expect(cam(p, 2).length).toBe(1);
  });
  it("crossfade, wipe and slide draw both angles while the transition runs", () => {
    const p = proj();
    p.cut = [{ id: "c", frame: "f1", angle: "B", transition: "crossfade", len: 3 }];
    // starts at t = 2, runs for t = 2, 3, 4
    expect(cutAt(p, 2)).toMatchObject({ from: "A", angle: "B", k: 0.25 });
    expect(cutAt(p, 5)).toMatchObject({ angle: "B", k: 1 });
    expect(cutAt(p, 5).from).toBeUndefined();
    const x = cam(p, 3);
    expect(x.map(file)).toEqual(["f1.jpg", "b1.jpg"]);
    expect(x[0].opacity).toBe(1);
    expect(x[1].opacity).toBeCloseTo(0.5);
    // projects are immutable: an edit makes a new one
    const as = (transition: any): Project => ({ ...p, cut: [{ ...p.cut![0], transition }] });
    const w = cam(as("wipe"), 3);
    expect(w[1].clip).toEqual([0, 0, 960, 1080]);
    const s = cam(as("slide"), 3);
    expect(s[0].cx).toBeCloseTo(960 - 960);
    expect(s[1].cx).toBeCloseTo(960 + 960);
    expect(cam(p, 5).length).toBe(1);
  });
  it("only the first angle is cut out with a clean plate; others by colour", () => {
    const p = proj();
    p.tracks.find((t) => t.type === "camera")!.keyed = true;
    p.plates = [{ id: "pl", file: "projects/p/plates/pl.jpg", w: 1920, h: 1080, at: 0 }];
    p.matte = { ...p.matte, mode: "plate" };
    expect(cam(p, 0)[0].matte).not.toBeNull();
    expect(cam(p, 0, { angle: "B" })[0].matte).toBeNull();
    p.matte = { ...p.matte, mode: "chroma" };
    const m = cam(p, 0, { angle: "B" })[0].matte!;
    expect(m.key.startsWith("b0_")).toBe(true);
  });
  it("the other angles' pictures and their proxies are kept", () => {
    const p = proj();
    const files = ["projects/p/frames/b1.jpg", "projects/p/cache/proxy/b1.jpg", "projects/p/cache/mattes/b1_chroma_x.png", "projects/p/frames/old.jpg", "projects/p/cache/proxy/old.jpg"];
    expect(reclaimable(p, files)).toEqual(["projects/p/frames/old.jpg", "projects/p/cache/proxy/old.jpg"]);
  });
});
