// Loads what a resolved frame needs (pictures, video frames, text, mattes) and draws it with the compositor.
// Used by the preview worker and the export worker alike: same resolver, same loading, same drawing.
import { resolveFrame, type MatteRef, type RenderNode, type ResolveOpts } from "../model/resolve";
import type { Project } from "../model/types";
import { client } from "../lib/rpc";
import { readFile } from "../storage/opfs-core";
import type { MatteHandlers } from "../matte/matte.worker";
import MatteWorker from "../matte/matte.worker?worker";
import { type Drawer, type Prepared, type TexHandle } from "./gl";
import { makeCompositor } from "./compositor";
import { loadFonts, rasterShape, rasterText } from "./raster";
import { VideoSource } from "./video";

class Lru<V> {
  private m = new Map<string, V>();
  constructor(private max: number, private drop: (v: V) => void) {}
  get(k: string) { const v = this.m.get(k); if (v !== undefined) { this.m.delete(k); this.m.set(k, v); } return v; }
  set(k: string, v: V) {
    if (this.m.has(k)) this.drop(this.m.get(k)!);
    this.m.delete(k);
    this.m.set(k, v);
    while (this.m.size > this.max) { const [k0, v0] = this.m.entries().next().value!; this.m.delete(k0); this.drop(v0); }
  }
  clear() { for (const v of this.m.values()) this.drop(v); this.m.clear(); }
}

type Tex = { tex: TexHandle; w: number; h: number };

/** a pool of matte workers; ML jobs always go to the first so its model loads once */
export class MattePool {
  private workers: ReturnType<typeof client<MatteHandlers>>[] = [];
  onModelProgress?: (p: number) => void;
  constructor(size: number) {
    for (let i = 0; i < Math.max(1, size); i++) this.workers.push(client<MatteHandlers>(new MatteWorker(), (e) => e?.event === "model" && this.onModelProgress?.(e.p)));
  }
  private pick(ml: boolean) {
    if (ml) return this.workers[0];
    const rest = this.workers.length > 1 ? this.workers.slice(1) : this.workers;
    return rest.reduce((a, b) => (b.busy < a.busy ? b : a));
  }
  matte(ref: MatteRef, cachePath: string | null, iterations = 1) { return this.pick(ref.source === "ml").call("matte", [ref, cachePath, iterations]); }
  live(ref: MatteRef, bmp: ImageBitmap, w: number, h: number) { return this.pick(ref.source === "ml").call("live", [ref, bmp, w, h], [bmp]); }
  decide(file: string, hasPlate: boolean, tol: number, soft: number) { return this.pick(false).call("decide", [file, hasPlate, tol, soft]); }
  warm(model: "fast" | "best") { return this.workers[0].call("warm", [model]); }
  resetTemporal() { return Promise.all(this.workers.map((w) => w.call("resetTemporal", []))); }
  terminate() { for (const w of this.workers) w.worker.terminate(); }
}

export const matteCachePath = (pid: string, key: string) => `projects/${pid}/cache/mattes/${key}.bin`;

export function decodeMatteFile(buf: ArrayBuffer) {
  const dv = new DataView(buf);
  const w = dv.getUint32(0, true), h = dv.getUint32(4, true);
  return { alpha: new Uint8Array(buf, 8, w * h), w, h };
}

/** the original of a derived proxy path, for when a proxy is missing */
export function originalOf(path: string): string[] {
  const m = path.match(/^projects\/([^/]+)\/cache\/proxy\/([^/]+)\.jpg$/);
  if (!m) return [];
  return [`projects/${m[1]}/frames/${m[2]}.jpg`, `projects/${m[1]}/plates/${m[2]}.jpg`];
}

export class Renderer {
  gl: Drawer;
  project: Project | null = null;
  private pics: Lru<Tex>;
  private texts: Lru<Tex>;
  private mattes: Lru<Tex>;
  private videos = new Map<string, Promise<VideoSource>>();
  private liveTex: Tex | null = null;
  private liveMatte: Tex | null = null;
  liveSize = { w: 0, h: 0 };
  /** called when a matte had to be computed (not cached): key, ms */
  onMatte?: (key: string, ms: number) => void;

  constructor(canvas: OffscreenCanvas, public pool: MattePool, cacheSize = 48) {
    this.gl = makeCompositor(canvas);
    const drop = (t: Tex) => this.gl.free(t.tex);
    this.pics = new Lru(cacheSize, drop);
    this.texts = new Lru(64, drop);
    this.mattes = new Lru(cacheSize, drop);
    loadFonts();
  }

  setProject(p: Project) {
    if (this.project && this.project.id !== p.id) { this.pics.clear(); this.texts.clear(); this.mattes.clear(); }
    this.project = p;
  }

  setLive(bmp: ImageBitmap) {
    this.liveTex = { tex: this.gl.texture(bmp, this.liveTex?.tex), w: bmp.width, h: bmp.height };
    this.liveSize = { w: bmp.width, h: bmp.height };
    bmp.close();
  }
  setLiveMatte(alpha: Uint8Array | null, w: number, h: number) {
    if (!alpha) { if (this.liveMatte) this.gl.free(this.liveMatte.tex); this.liveMatte = null; return; }
    this.liveMatte = { tex: this.gl.matteTexture(alpha, w, h, this.liveMatte?.tex), w, h };
  }

  private async picture(file: string): Promise<Tex | null> {
    const hit = this.pics.get(file);
    if (hit) return hit;
    for (const path of [file, ...originalOf(file)]) {
      const f = await readFile(path);
      if (!f || !f.size) continue; // missing, or created but not written yet (a proxy right after the shutter)
      const bmp = await createImageBitmap(f).catch(() => null);
      if (!bmp) continue;
      const t = { tex: this.gl.texture(bmp), w: bmp.width, h: bmp.height };
      bmp.close();
      this.pics.set(file, t);
      return t;
    }
    return null;
  }

  private video(file: string) {
    let v = this.videos.get(file);
    if (!v) {
      v = readFile(file).then(async (f) => { if (!f) throw new Error(`missing ${file}`); return VideoSource.open(await f.arrayBuffer()); });
      this.videos.set(file, v);
      v.catch(() => this.videos.delete(file));
    }
    return v;
  }

  async matte(ref: MatteRef, iterations: number): Promise<Tex | null> {
    const hit = this.mattes.get(ref.key);
    if (hit) return hit;
    const pid = this.project!.id;
    const cached = await readFile(matteCachePath(pid, ref.key));
    let alpha: Uint8Array, w: number, h: number;
    if (cached) ({ alpha, w, h } = decodeMatteFile(await cached.arrayBuffer()));
    else {
      const r = await this.pool.matte(ref, matteCachePath(pid, ref.key), iterations);
      ({ alpha, w, h } = r);
      this.onMatte?.(ref.key, r.ms);
    }
    const t = { tex: this.gl.matteTexture(alpha, w, h), w, h };
    this.mattes.set(ref.key, t);
    return t;
  }

  /** load everything the nodes need; missing files are skipped rather than failing the frame */
  async prepare(nodes: RenderNode[], iterations = 1): Promise<Prepared[]> {
    await loadFonts();
    return Promise.all(nodes.map(async (n): Promise<Prepared> => {
      const s = n.source;
      let p: Prepared = {};
      try {
        if (s.kind === "image") { const t = await this.picture(s.file); if (t) p = { tex: t.tex, w: t.w, h: t.h }; }
        else if (s.kind === "live") { if (this.liveTex) p = { tex: this.liveTex.tex, w: this.liveTex.w, h: this.liveTex.h }; }
        else if (s.kind === "video") {
          const v = await this.video(s.file);
          const f = await v.frameAt(s.time);
          const t = this.texts.get("video:" + s.file);
          const tex = this.gl.texture(f, t?.tex);
          const vt = { tex, w: f.displayWidth, h: f.displayHeight };
          f.close();
          this.texts.set("video:" + s.file, vt);
          p = { tex, w: vt.w, h: vt.h };
        } else if (s.kind === "text" || s.kind === "shape") {
          const key = `${n.key}:${JSON.stringify(s)}:${n.scale.toFixed(3)}`;
          let t = this.texts.get(key);
          if (!t) {
            const c = s.kind === "text" ? rasterText(s, n.scale) : rasterShape(s, n.scale);
            t = { tex: this.gl.texture(c), w: c.width, h: c.height };
            this.texts.set(key, t);
          }
          p = { tex: t.tex, w: t.w, h: t.h, rasterised: true };
        }
        if (n.matte) {
          if (n.matte.frameId === "live") { if (this.liveMatte) p.matte = this.liveMatte.tex; }
          else { const m = await this.matte(n.matte, iterations); if (m) p.matte = m.tex; }
        }
      } catch (e) { console.warn("skip layer", n.key, e); }
      return p;
    }));
  }

  /** resolve, load and draw frame t */
  async render(t: number, opts: ResolveOpts, mode: "preview" | "export" | "alpha", iterations = 1) {
    if (!this.project) return [];
    const nodes = resolveFrame(this.project, t, opts);
    const prep = await this.prepare(nodes, iterations);
    this.gl.draw(nodes, prep, opts.width, opts.height, mode);
    return nodes;
  }

  close() {
    this.pics.clear(); this.texts.clear(); this.mattes.clear();
    for (const v of this.videos.values()) v.then((x) => x.close()).catch(() => {});
    this.videos.clear();
  }
}
