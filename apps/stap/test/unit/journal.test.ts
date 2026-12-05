import { describe, expect, it } from "vitest";
import { apply, batch, del, ins, mov, set } from "../../src/model/ops";
import { Journal, replay, type JournalRecord } from "../../src/model/journal";
import { newProjectState, reclaimable } from "../../src/storage/projects";
import type { Project } from "../../src/model/types";

const frame = (id: string, pid = "p") => ({ id, file: `projects/${pid}/frames/${id}.jpg`, w: 4, h: 3, at: 0, hold: 1 });

describe("ops", () => {
  it("set/ins/del/mov invert exactly and never mutate the input", () => {
    const s0 = { a: 1, list: [{ id: "x", v: 1 }, { id: "y", v: 2 }] };
    const frozen = structuredClone(s0);
    const ops = [set(["a"], 5), ins(["list"], 1, { id: "z", v: 3 }), set(["list", "#y", "v"], 9), mov(["list"], 0, 2), del(["list"], 0), set(["b"], "new")];
    let s: any = s0;
    const invs = [];
    for (const o of ops) { const r = apply(s, o); s = r.state; invs.unshift(r.inverse); }
    expect(s0).toEqual(frozen);
    expect(s).toEqual({ a: 5, b: "new", list: [{ id: "y", v: 9 }, { id: "x", v: 1 }] });
    for (const i of invs) s = apply(s, i).state;
    expect(s).toEqual(frozen);
  });
  it("batch inverse runs in reverse", () => {
    const s0 = { list: [1, 2, 3] };
    const r = apply(s0, batch(del(["list"], 0), del(["list"], 0), ins(["list"], 1, 7)));
    expect(r.state).toEqual({ list: [3, 7] });
    expect(apply(r.state, r.inverse).state).toEqual(s0);
  });
  it("id paths survive reordering", () => {
    const s0 = { t: [{ id: "a", n: 0 }, { id: "b", n: 0 }] };
    const s1 = apply(s0, mov(["t"], 1, 0)).state;
    expect(apply(s1, set(["t", "#a", "n"], 1)).state).toEqual({ t: [{ id: "b", n: 0 }, { id: "a", n: 1 }] });
  });
});

describe("journal", () => {
  function run() {
    const recs: JournalRecord[] = [{ seq: 0, kind: "base", state: newProjectState("t", "p"), at: 0 }];
    const j = new Journal<Project>(replay(recs), (r) => recs.push(r));
    return { j, recs };
  }
  it("replay reproduces the live state through undo, redo and new edits", () => {
    const { j, recs } = run();
    j.commit(ins(["frames"], 0, frame("f1")), "shoot");
    j.commit(ins(["frames"], 1, frame("f2")), "shoot");
    j.commit(set(["name"], "Rocket"), "rename");
    j.undo();
    j.undo();
    j.redo();
    j.commit(set(["fps"], 24), "fps"); // drops the remaining redo
    expect(j.canRedo).toBe(false);
    const r = replay<Project>(recs);
    expect(r.state).toEqual(j.state);
    expect(r.state.frames.map((f) => f.id)).toEqual(["f1", "f2"]);
    expect(r.state.name).toBe("t");
    expect(r.state.fps).toBe(24);
    expect(r.done.length).toBe(j.done.length);
    // undo after reload continues where the editor was
    const j2 = new Journal<Project>(r, () => {});
    j2.undo(); j2.undo(); j2.undo();
    expect(j2.state.frames).toEqual([]);
    expect(j2.canUndo).toBe(false);
  });
  it("is append-only: seqs strictly increase and undo/redo are records", () => {
    const { j, recs } = run();
    j.commit(set(["fps"], 8), "fps");
    j.undo();
    j.redo();
    expect(recs.map((r) => r.kind)).toEqual(["base", "op", "undo", "redo"]);
    expect(recs.map((r) => r.seq)).toEqual([0, 1, 2, 3]);
    expect(() => replay([...recs, { seq: 2, kind: "undo", at: 0 }])).toThrow();
  });
  it("a later base record resets history (vacuum)", () => {
    const { j, recs } = run();
    j.commit(set(["fps"], 8), "fps");
    recs.push({ seq: 2, kind: "base", state: j.state, at: 0 });
    const r = replay<Project>(recs);
    expect(r.state.fps).toBe(8);
    expect(r.done.length).toBe(0);
  });
});

describe("vacuum", () => {
  it("reclaims unreferenced originals and orphaned derived files only", () => {
    const s = newProjectState("t", "p");
    s.frames = [frame("keep")];
    s.plates = [{ id: "pl", file: "projects/p/plates/pl.jpg", w: 1, h: 1, at: 0 }];
    const files = [
      "projects/p/frames/keep.jpg", "projects/p/frames/gone.jpg",
      "projects/p/plates/pl.jpg", "projects/p/audio/old.webm",
      "projects/p/cache/proxy/keep.jpg", "projects/p/cache/proxy/gone.jpg",
      "projects/p/cache/thumb/gone.jpg",
      "projects/p/cache/mattes/keep_chroma_ab12_854.bin", "projects/p/cache/mattes/gone_chroma_ab12_854.bin",
      "projects/p/manifest.json", "projects/p/export/job1/index.json",
    ];
    expect(reclaimable(s, files).sort()).toEqual([
      "projects/p/audio/old.webm", "projects/p/cache/mattes/gone_chroma_ab12_854.bin",
      "projects/p/cache/proxy/gone.jpg", "projects/p/cache/thumb/gone.jpg", "projects/p/frames/gone.jpg",
    ]);
  });
});
