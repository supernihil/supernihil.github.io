// THE resolver. Preview and export both call resolveFrame; they differ only in `opts` (size and quality).
// It is pure: same project + same t + same opts → same nodes. No I/O, no clocks, no randomness.
import type { Angle, Blend, Clip, CutPoint, Frame, MatteParams, MatteSource, Project, Shot, Track, Transition } from "./types";
import { MAIN_ANGLE } from "./types";

export type Quality = "preview" | "export";
export interface ResolveOpts {
  width: number; // output size in pixels
  height: number;
  quality: Quality;
  /** live camera view: replaces the camera frame at t (used while shooting) */
  live?: boolean;
  /** onion skin: ghosts of the frames before t (only used with live, or when scrubbing in the shoot view) */
  onion?: { count: number; opacity: number; decay: number };
  /** skip the matte (the "show original" toggle) */
  noMatte?: boolean;
  /** size of the live camera picture (it can differ from the film's shape: a phone turned on its side) */
  liveSize?: { w: number; h: number };
  /** show this camera angle all the way, instead of the final cut (the director's angle views, per-angle export) */
  angle?: string;
}

export type NodeSource =
  | { kind: "image"; file: string; w: number; h: number } // a JPEG/PNG in OPFS
  | { kind: "live"; w: number; h: number } // the live camera picture
  | { kind: "video"; file: string; w: number; h: number; time: number }
  | { kind: "solid"; color: string }
  | { kind: "gradient"; a: string; b: string; angle: number }
  | { kind: "text"; text: string; font: string; size: number; color: string; outline?: string; box?: string; fill?: string }
  | { kind: "shape"; shape: string; w: number; h: number; fill: string; stroke?: string };

export interface MatteRef {
  source: MatteSource;
  /** the picture to cut out (proxy for preview, original for export) */
  file: string;
  /** clean plate at the same quality (plate diff only) */
  plate?: string;
  frameId: string; // "live" for the live view
  params: MatteParams;
  /** resolution the matte is computed at (long side) */
  size: number;
  /** stable cache key: frame, source, params and size */
  key: string;
}

export interface RenderNode {
  key: string; // stable identity, for texture caches
  source: NodeSource;
  /** placement in output pixels: centre, scale (output px per source px), rotation (deg), mirror */
  cx: number;
  cy: number;
  scale: number;
  rot: number;
  flipX: boolean;
  /** fill the whole canvas, ignoring placement (solid and gradient backgrounds) */
  fill?: boolean;
  opacity: number;
  blend: Blend;
  matte: MatteRef | null;
  lightWrap: number; // 0..1, only with a matte
  onion?: boolean;
  /** draw only inside this rectangle of the output (x0, y0, x1, y1), for a wipe */
  clip?: [number, number, number, number];
}

// ---- time ----

const starts = new WeakMap<Frame[], number[]>();
/** output frame where each camera frame starts (memoised per frames array; arrays are immutable) */
export function frameStarts(frames: Frame[]): number[] {
  let s = starts.get(frames);
  if (!s) {
    s = [];
    let t = 0;
    for (const f of frames) { s.push(t); t += Math.max(1, f.hold | 0); }
    s.push(t);
    starts.set(frames, s);
  }
  return s;
}

/** which camera frame is on screen at output frame t */
export function frameIndexAt(frames: Frame[], t: number): number {
  const s = frameStarts(frames);
  if (!frames.length || t < 0) return -1;
  if (t >= s[s.length - 1]) return frames.length - 1;
  let lo = 0, hi = frames.length - 1;
  while (lo < hi) { const m = (lo + hi + 1) >> 1; if (s[m] <= t) lo = m; else hi = m - 1; }
  return lo;
}

export const cameraLength = (p: Project) => frameStarts(p.frames)[p.frames.length];

/** length of the film in output frames: the camera frames, or the last clip end if something runs longer */
export function duration(p: Project): number {
  let d = cameraLength(p);
  for (const tr of p.tracks) for (const c of tr.clips) if (c.src.kind !== "frames" && c.len > 0) d = Math.max(d, c.start + c.len);
  return Math.max(1, d);
}

/** a clip with len 0 lasts the whole film */
export const clipActive = (c: Clip, t: number) => c.len <= 0 || (t >= c.start && t < c.start + c.len);

/** source time (seconds) a time-based clip shows at output frame t */
export function sourceTime(c: Clip, t: number, fps: number, srcDuration?: number): number {
  if (c.freeze !== undefined) return c.freeze;
  let s = c.offset + ((t - (c.len > 0 ? c.start : 0)) / fps) * (c.speed || 1);
  if (srcDuration && srcDuration > 0) {
    if (c.loop) s = c.offset + (((s - c.offset) % (srcDuration - c.offset)) + (srcDuration - c.offset)) % (srcDuration - c.offset);
    else s = Math.min(s, Math.max(0, srcDuration - 1 / 1000));
  }
  return Math.max(0, s);
}

// ---- angles and the final cut ----

const ONE: Angle[] = [{ id: MAIN_ANGLE, name: "", from: { kind: "here" } }];
/** the film's camera angles; a film from before angles existed has one */
export const anglesOf = (p: Project): Angle[] => (p.angles?.length ? p.angles : ONE);
export const firstAngle = (p: Project) => anglesOf(p)[0].id;

/** this angle's picture of frame f, if that camera delivered one */
export function shotOf(p: Project, f: Frame, angle: string): Shot | undefined {
  if (angle === firstAngle(p)) return f;
  return f.shots?.[angle];
}

/** the picture to show for an angle at frame i: its own, or (if that camera missed the moment) the nearest one before, else after */
export function shotAt(p: Project, i: number, angle: string): Shot | undefined {
  for (let j = i; j >= 0; j--) { const s = p.frames[j] && shotOf(p, p.frames[j], angle); if (s) return s; }
  for (let j = i + 1; j < p.frames.length; j++) { const s = shotOf(p, p.frames[j], angle); if (s) return s; }
  return undefined;
}

export interface CutAt { angle: string; from?: string; k: number; transition: Transition }
export interface PlacedCut extends CutPoint { start: number; from: string }

const placed = new WeakMap<Project, PlacedCut[]>();
/** the cut points that still point at a frame and an angle, in film order, each knowing where it starts and what it leaves */
export function cutList(p: Project): PlacedCut[] {
  let out = placed.get(p);
  if (out) return out;
  const st = frameStarts(p.frames);
  const at = new Map(p.frames.map((f, i) => [f.id, i]));
  const ids = new Set(anglesOf(p).map((a) => a.id));
  const ok = (p.cut || []).filter((c) => at.has(c.frame) && ids.has(c.angle)).map((c) => ({ ...c, start: st[at.get(c.frame)!], from: "" }));
  ok.sort((a, b) => a.start - b.start);
  // one cut per frame: the last one written wins
  const one: PlacedCut[] = [];
  for (const c of ok) { if (one.length && one[one.length - 1].start === c.start) one.pop(); one.push(c); }
  let prev = firstAngle(p);
  out = [];
  for (const c of one) { if (c.angle !== prev) out.push({ ...c, from: prev }); prev = c.angle; }
  placed.set(p, out);
  return out;
}

/** which angle the final cut shows at output frame t, and how far into a transition from another angle it is */
/** the film as seen by one camera only: every frame from that angle (to save one camera's film) */
export function soloAngle(p: Project, angle: string): Project {
  if (!p.frames.length || !anglesOf(p).some((a) => a.id === angle)) return p;
  return { ...p, cut: [{ id: "solo", frame: p.frames[0].id, angle, transition: "cut", len: 1 }] };
}

export function cutAt(p: Project, t: number): CutAt {
  const list = cutList(p);
  let c: PlacedCut | undefined;
  for (const x of list) { if (x.start <= t) c = x; else break; }
  if (!c) return { angle: firstAngle(p), k: 1, transition: "cut" };
  const len = c.transition === "cut" ? 0 : Math.max(1, c.len | 0);
  if (t - c.start >= len) return { angle: c.angle, k: 1, transition: c.transition };
  return { angle: c.angle, from: c.from, k: (t - c.start + 1) / (len + 1), transition: c.transition };
}

// ---- matte ----

export const PREVIEW_LONG = 854; // 480p proxies
export function matteSourceOf(p: Project): MatteSource | null {
  const m = p.matte;
  if (m.mode === "off") return null;
  if (m.mode !== "auto") return m.mode;
  if (m.decided) return m.decided.source;
  return p.plates.length ? "plate" : null;
}

/** short stable hash of the params that change a matte */
export function paramsHash(src: MatteSource, q: MatteParams, quality: Quality): string {
  const pick =
    src === "plate" ? [q.plateThreshold, q.plateSoftness] :
    src === "chroma" ? [q.keyColor, q.tolerance, q.softness] :
    [q.model];
  const all = JSON.stringify([...pick, q.erode, q.feather, q.refine, quality]);
  let h = 2166136261;
  for (let i = 0; i < all.length; i++) { h ^= all.charCodeAt(i); h = Math.imul(h, 16777619); }
  return (h >>> 0).toString(36);
}

export function platePath(p: Project, quality: Quality): string | undefined {
  const file = p.plateMedian || p.plates[p.plates.length - 1]?.file;
  if (!file) return undefined;
  return quality === "preview" ? proxyOf(p.id, file) : file;
}

/** OPFS path of the 480p proxy of a stored original */
export function proxyOf(pid: string, file: string) {
  const id = file.split("/").pop()!.replace(/\.[^.]+$/, "");
  return `projects/${pid}/cache/proxy/${id}.jpg`;
}

function matteFor(p: Project, frameId: string, file: string, opts: ResolveOpts): MatteRef | null {
  if (opts.noMatte) return null;
  const source = matteSourceOf(p);
  if (!source) return null;
  const plate = platePath(p, opts.quality);
  if (source === "plate" && !plate) return null;
  const size = opts.quality === "preview" ? PREVIEW_LONG : Math.max(p.width, p.height);
  const ph = paramsHash(source, p.matte.params, opts.quality);
  return {
    source, file, plate: source === "plate" ? plate : undefined, frameId, params: p.matte.params, size,
    key: `${frameId}_${source}_${ph}${source === "plate" ? "_" + (plate || "").split("/").pop()!.replace(/\.[^.]+$/, "") : ""}_${size}`,
  };
}

// ---- the resolver ----

export function resolveFrame(p: Project, t: number, opts: ResolveOpts): RenderNode[] {
  const k = opts.width / p.width; // project px → output px
  const nodes: RenderNode[] = [];
  const fi = frameIndexAt(p.frames, t);
  const asset = (id: string) => p.assets.find((a) => a.id === id);
  const fitScale = (w: number, h: number) => Math.min(opts.width / w, opts.height / h);
  // camera pictures fill the film's shape: a picture of another shape is cropped (the original stays whole)
  const fillScale = (w: number, h: number) => Math.max(opts.width / w, opts.height / h);
  const place = (c: Clip, track: Track, source: NodeSource, natural: number, key: string, matte: MatteRef | null = null): RenderNode => ({
    key, source,
    cx: opts.width / 2 + c.transform.x * k,
    cy: opts.height / 2 + c.transform.y * k,
    scale: natural * c.transform.scale,
    rot: c.transform.rot || 0,
    flipX: !!c.transform.flipX,
    opacity: clamp01(c.opacity * track.opacity),
    blend: track.blend,
    matte,
    lightWrap: matte ? p.matte.params.lightWrap : 0,
  });
  const pic = (file: string) => (opts.quality === "preview" ? proxyOf(p.id, file) : file);

  for (const track of p.tracks) {
    if (track.hidden || track.type === "audio") continue;
    for (const c of track.clips) {
      if (c.src.kind === "frames") {
        // live view: the camera picture stands in for the frame being shot (one past the end)
        if (opts.live) {
          const w = opts.liveSize?.w || p.width, h = opts.liveSize?.h || p.height;
          const matte = track.keyed ? matteFor(p, "live", "live", opts) : null;
          nodes.push(place(c, track, { kind: "live", w, h }, fillScale(w, h), "live", matte));
          continue;
        }
        if (fi < 0) continue;
        const shown = opts.angle ? { angle: opts.angle, k: 1, transition: "cut" as Transition } : cutAt(p, t);
        const cam = (angle: string): RenderNode | null => {
          const sh = shotAt(p, fi, angle);
          if (!sh) return null;
          const main = angle === firstAngle(p);
          const id = main ? (sh as Frame).id : sh.file.split("/").pop()!.replace(/\.[^.]+$/, "");
          // a clean plate is a picture of the first camera's view: other angles are cut out by colour or ML only
          const matte = track.keyed && (main || matteSourceOf(p) !== "plate") ? matteFor(p, id, pic(sh.file), opts) : null;
          return place(c, track, { kind: "image", file: pic(sh.file), w: sh.w, h: sh.h }, fillScale(sh.w, sh.h), `f:${id}:${opts.quality}`, matte);
        };
        const to = cam(shown.angle);
        if (shown.from && shown.k < 1) {
          const from = cam(shown.from), k = shown.k, W = opts.width;
          if (from && to) {
            if (shown.transition === "slide") { from.cx -= k * W; to.cx += (1 - k) * W; }
            else if (shown.transition === "wipe") to.clip = [0, 0, k * W, opts.height];
            else to.opacity *= k;
          }
          if (from) nodes.push(from);
        }
        if (to) nodes.push(to);
        continue;
      }
      if (!clipActive(c, t)) continue;
      const s = c.src;
      switch (s.kind) {
        case "solid":
        case "gradient":
          nodes.push({ ...place(c, track, s, 1, `${s.kind}:${c.id}`), fill: true });
          break;
        case "plate": {
          const file = platePath(p, opts.quality);
          const pl = p.plates[p.plates.length - 1];
          if (file && pl) nodes.push(place(c, track, { kind: "image", file, w: pl.w, h: pl.h }, fillScale(pl.w, pl.h), `plate:${file}`));
          break;
        }
        case "cam2": {
          const f = opts.live ? p.frames[p.frames.length - 1] : p.frames[fi];
          if (f?.bg) nodes.push(place(c, track, { kind: "image", file: pic(f.bg), w: f.w, h: f.h }, fillScale(f.w, f.h), `cam2:${f.id}:${opts.quality}`));
          break;
        }
        case "asset": {
          const a = asset(s.id);
          if (!a || !a.w || !a.h) break;
          // a backdrop fills the film; a picture or video laid on top fits inside it
          const sc = track.type === "background" ? fillScale(a.w, a.h) : fitScale(a.w, a.h);
          if (a.kind === "image") nodes.push(place(c, track, { kind: "image", file: a.file, w: a.w, h: a.h }, sc, `img:${c.id}`));
          else if (a.kind === "video") {
            const time = sourceTime(c, t, p.fps, a.duration);
            nodes.push(place(c, track, { kind: "video", file: a.file, w: a.w, h: a.h, time }, sc, `vid:${c.id}`));
          }
          break;
        }
        case "text":
          nodes.push(place(c, track, { kind: "text", text: s.text, font: s.font, size: s.size, color: s.color, outline: s.outline, box: s.box, fill: s.fill }, k, `text:${c.id}`));
          break;
        case "shape":
          nodes.push(place(c, track, { kind: "shape", shape: s.shape, w: s.w, h: s.h, fill: s.fill, stroke: s.stroke }, k, `shape:${c.id}`));
          break;
      }
    }
  }

  // onion skin: earlier frames, faintest first, drawn over everything. Together they cover the picture under
  // them by exactly `opacity`, however many there are, so the live view never drowns.
  if (opts.onion && opts.onion.count > 0 && p.frames.length) {
    const cam = p.tracks.find((x) => x.type === "camera");
    const clip = cam?.clips.find((c) => c.src.kind === "frames");
    const last = opts.live ? p.frames.length - 1 : fi - 1;
    const alphas = onionAlphas(Math.min(opts.onion.count, last + 1), opts.onion.opacity, opts.onion.decay);
    const angle = opts.angle || firstAngle(p);
    for (let n = opts.onion.count; n >= 1; n--) {
      const f = p.frames[last - n + 1];
      const sh = f && shotOf(p, f, angle);
      if (!sh || !clip || !cam) continue;
      const a = alphas[n - 1];
      const file = proxyOf(p.id, sh.file); // ghosts are always drawn from proxies
      const id = sh === f ? f.id : sh.file.split("/").pop()!.replace(/\.[^.]+$/, "");
      nodes.push({ ...place(clip, cam, { kind: "image", file, w: sh.w, h: sh.h }, fillScale(sh.w, sh.h), `f:${id}:preview`), opacity: clamp01(a), blend: "normal", matte: null, lightWrap: 0, onion: true });
    }
  }
  return nodes;
}

const clamp01 = (v: number) => Math.max(0, Math.min(1, v));

// ---- audio ----

export interface AudioEvent {
  clipId: string;
  file: string;
  when: number; // seconds into the film
  offset: number; // seconds into the source
  duration: number; // seconds to play
  volume: number;
  fadeIn: number;
  fadeOut: number;
  fx: string;
  speed: number;
}

/** every sound the film plays, in time order. Used by the preview player and by the export mixdown. */
export function resolveAudio(p: Project): AudioEvent[] {
  const out: AudioEvent[] = [];
  const total = duration(p) / p.fps;
  for (const tr of p.tracks) {
    if (tr.type !== "audio" || tr.muted || tr.hidden) continue;
    for (const c of tr.clips) {
      if (c.src.kind !== "asset") continue;
      const id = c.src.id;
      const a = p.assets.find((x) => x.id === id);
      if (!a || a.kind !== "audio") continue;
      const when = c.start / p.fps;
      const speed = c.speed || 1;
      const avail = ((a.duration || 0) - c.offset) / speed;
      const dur = Math.max(0, Math.min(c.len > 0 ? c.len / p.fps : avail, avail, total - when));
      if (dur <= 0) continue;
      out.push({ clipId: c.id, file: a.file, when, offset: c.offset, duration: dur, volume: (c.volume ?? 1) * tr.opacity, fadeIn: c.fadeIn || 0, fadeOut: c.fadeOut || 0, fx: c.fx || "none", speed });
    }
  }
  return out.sort((a, b) => a.when - b.when);
}

/**
 * Opacity of each onion layer (index 0 = the newest). Layer n weighs (1 − decay)^n relative to the newest,
 * and the layers together cover what is under them by `total`: 1 − Π(1 − aₙ) = total.
 */
export function onionAlphas(count: number, total: number, decay: number): number[] {
  if (count <= 0) return [];
  const w = Array.from({ length: count }, (_, n) => Math.pow(1 - decay, n));
  const cover = (k: number) => 1 - w.reduce((acc, x) => acc * (1 - Math.min(1, k * x)), 1);
  const T = clamp01(total);
  let lo = 0, hi = 1;
  for (let i = 0; i < 40; i++) { const mid = (lo + hi) / 2; if (cover(mid) < T) lo = mid; else hi = mid; }
  return w.map((x) => Math.min(1, lo * x));
}
