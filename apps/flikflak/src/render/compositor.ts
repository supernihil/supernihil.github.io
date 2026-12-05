// Pick a compositor. WebGL2 is tried on a small scratch canvas first: some graphics drivers hand out a
// WebGL2 context that then fails to compile the shaders or draws nothing, and a canvas that has had a
// WebGL context can never get a 2D one. Only a context that draws a known colour correctly is used.
import type { RenderNode } from "../model/resolve";
import { Compositor, type Drawer } from "./gl";
import { Compositor2D } from "./canvas2d";

let verdict: { ok: boolean; why: string } | null = null;
let forced = false;

/** use the 2D canvas whatever WebGL can do (testing, or a user setting) */
export function force2d(on: boolean) { forced = on; }

export function webglWorks() {
  if (verdict) return verdict;
  try {
    const c = new OffscreenCanvas(4, 4);
    const g = new Compositor(c);
    const node = { key: "test", source: { kind: "solid", color: "#ff8000" }, cx: 2, cy: 2, scale: 1, rot: 0, flipX: false, fill: true, opacity: 1, blend: "normal", matte: null, lightWrap: 0 } as unknown as RenderNode;
    g.draw([node], [{}], 4, 4, "export");
    const px = g.read();
    const err = g.gl.getError();
    g.gl.getExtension("WEBGL_lose_context")?.loseContext();
    const ok = Math.abs(px[0] - 255) < 8 && Math.abs(px[1] - 128) < 8 && px[2] < 8 && err === 0;
    verdict = { ok, why: ok ? "" : `test draw gave ${px.slice(0, 4).join(",")} (gl error ${err})` };
  } catch (e) {
    verdict = { ok: false, why: (e as Error)?.message || String(e) };
  }
  if (!verdict.ok) console.warn("[flikflak] WebGL2 unusable, drawing with the 2D canvas:", verdict.why);
  return verdict;
}

export function makeCompositor(canvas: OffscreenCanvas): Drawer {
  if (!forced && webglWorks().ok) {
    try { return new Compositor(canvas); } catch (e) { console.warn("[flikflak] WebGL2 failed on the real canvas:", e); }
  }
  return new Compositor2D(canvas);
}
