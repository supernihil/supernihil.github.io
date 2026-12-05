import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { STRINGS } from "../../src/strings";
import { SFX } from "../../src/audio/sfx";

function files(d: string): string[] {
  return readdirSync(d).flatMap((f) => { const p = join(d, f); return statSync(p).isDirectory() ? files(p) : /\.tsx?$/.test(f) ? [p] : []; });
}
const src = new URL("../../src", import.meta.url).pathname;

describe("strings", () => {
  it("Danish and English have the same keys", () => {
    expect(Object.keys(STRINGS.en).sort()).toEqual(Object.keys(STRINGS.da).sort());
  });
  it("every key the code uses exists, including the families built at runtime", () => {
    const used = new Set<string>();
    for (const f of files(src)) for (const m of readFileSync(f, "utf8").matchAll(/\bt(?:r)?\("([a-zA-Z0-9_.-]+)"\s*[,)]/g)) used.add(m[1]);
    const dyn: Record<string, string[]> = {
      "mode.": ["shoot", "film", "draw", "background", "sound", "export"],
      "track.": ["camera", "plate", "background", "overlay-video", "image", "text", "effect", "audio"],
      "bg.m.": ["auto", "plate", "chroma", "ml"], "bg.auto.": ["plate", "chroma", "ml"],
      "export.f.": ["mp4", "webm", "gif", "png", "pdf"], "export.d.": ["mp4", "webm", "gif", "png", "pdf"],
      "export.stage.": ["audio", "matte", "encode", "mux"], "blend.": ["normal", "screen", "multiply", "add"],
      "shoot.error.": ["denied", "none", "failed"], "sfx.": SFX.map((s) => s.id), "fx.": ["none", "robot", "alien", "echo"],
    };
    for (const [pre, xs] of Object.entries(dyn)) for (const x of xs) used.add(pre + x);
    const missing = [...used].filter((k) => !(k in STRINGS.da) || !(k in STRINGS.en));
    expect(missing).toEqual([]);
  });
  it("placeholders match between languages", () => {
    const ph = (s: string) => (s.match(/\{\w+\}/g) || []).sort().join();
    for (const k of Object.keys(STRINGS.da)) expect(ph(STRINGS.en[k]), k).toBe(ph(STRINGS.da[k]));
  });
});
