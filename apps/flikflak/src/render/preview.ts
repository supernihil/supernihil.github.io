// Main-thread handle on the preview worker. Renders are coalesced: while one is drawing, only the newest
// request waits, so scrubbing and the live view never build a backlog.
import { client } from "../lib/rpc";
import type { RenderHandlers } from "./render.worker";
import RenderWorker from "./render.worker?worker";
import type { ResolveOpts } from "../model/resolve";
import type { Project } from "../model/types";

type Req = { t: number; opts: ResolveOpts };
type C = ReturnType<typeof client<RenderHandlers>>;

class Preview {
  c: C | null = null;
  private canvas: HTMLCanvasElement | null = null;
  private busy = false;
  private next: Req | null = null;
  private liveBusy = false;
  private projectSent: Project | null = null;
  lastMs = 0;
  kind: "webgl" | "2d" | "" = "";
  onModel?: (p: number) => void;
  onMatte?: (ms: number) => void;
  private waiters: (() => void)[] = [];

  /** attach to a canvas once; the canvas is handed to the worker for good */
  attach(canvas: HTMLCanvasElement) {
    if (this.canvas === canvas) return;
    if (this.c) this.c.worker.terminate();
    this.canvas = canvas;
    this.projectSent = null;
    const w = new RenderWorker();
    this.c = client<RenderHandlers>(w, (e) => {
      if (e?.event === "model") this.onModel?.(e.p);
      if (e?.event === "matte") this.onMatte?.(e.ms);
    });
    const off = canvas.transferControlToOffscreen();
    const cores = navigator.hardwareConcurrency || 4;
    this.c.call("init", [off, Math.max(1, Math.min(3, cores - 2)), only2d()], [off])
      .then((r) => { this.kind = r.kind; console.info(`[flikflak] drawing with ${r.kind === "webgl" ? "WebGL2" : "the 2D canvas"}`); })
      .catch((e) => console.error("[flikflak] the preview could not start:", e));
  }

  setProject(p: Project) {
    if (!this.c || this.projectSent === p) return;
    this.projectSent = p;
    this.c.call("setProject", [p]);
  }

  render(t: number, opts: ResolveOpts) {
    this.next = { t, opts };
    if (!this.busy) this.pump();
  }
  /** resolves after everything requested so far has been drawn */
  idle(): Promise<void> { return this.busy ? new Promise((r) => this.waiters.push(r)) : Promise.resolve(); }

  private async pump() {
    if (!this.c) return;
    this.busy = true;
    while (this.next) {
      const r = this.next;
      this.next = null;
      try { const res = await this.c.call("render", [r.t, r.opts]); this.lastMs = res.ms; } catch (e) { console.warn(e); }
    }
    this.busy = false;
    this.waiters.splice(0).forEach((f) => f());
  }

  /** push a live camera picture; dropped if the previous one is still being taken in */
  async live(video: HTMLVideoElement, keyed: boolean, maxLong = 854) {
    if (!this.c || this.liveBusy || !video.videoWidth) return false;
    this.liveBusy = true;
    try {
      const k = Math.min(1, maxLong / Math.max(video.videoWidth, video.videoHeight));
      const bmp = await createImageBitmap(video, { resizeWidth: Math.round(video.videoWidth * k), resizeHeight: Math.round(video.videoHeight * k), resizeQuality: "low" });
      await this.c.call("live", [bmp, keyed], [bmp]);
      return true;
    } catch { return false; } finally { this.liveBusy = false; }
  }

  decide(file: string, hasPlate: boolean, tol: number, soft: number) { return this.c!.call("decide", [file, hasPlate, tol, soft]); }
  warmModel(model: "fast" | "best") { return this.c!.call("warmModel", [model]); }
  warmMattes(from: number, to: number, opts: ResolveOpts) { return this.c!.call("warmMattes", [from, to, opts]); }
  median(files: string[], out: string) { return this.c!.call("median", [files, out]); }
}

/** `?render=2d` (kept for the session) skips WebGL: for testing the fallback, or a machine where WebGL misbehaves */
export function only2d() {
  try {
    const q = new URLSearchParams(location.search).get("render");
    if (q) sessionStorage.setItem("stap.render", q);
    return sessionStorage.getItem("stap.render") === "2d";
  } catch { return false; }
}

export const preview = new Preview();
