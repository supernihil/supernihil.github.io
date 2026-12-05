// Editor state (Zustand). The project itself lives in the journal; the store mirrors journal.state and
// adds view state (mode, current frame, selection). Every edit goes through `commit`, so it is undoable.
import { create } from "zustand";
import { batch, del, ins, mov, set, type Op } from "../model/ops";
import { anglesOf, duration, frameIndexAt, frameStarts } from "../model/resolve";
import type { Angle, Clip, ClipSource, CutPoint, Frame, Project, Shape, Shot, Track, TrackType, Transition } from "../model/types";
import { IDENTITY, SHAPES } from "../model/types";
import { openProject, type OpenProject } from "../storage/projects";
import { uid } from "../lib/id";

export type Mode = "shoot" | "film" | "draw" | "background" | "sound" | "export";

export interface Prefs {
  onion: number; // layers, 0 = off
  onionOpacity: number;
  guides: { thirds: boolean; centre: boolean; safe: boolean };
  hold: number; // default hold for new frames
  cameraId?: string;
  cam2Id?: string;
  mirror: boolean;
  soundShutter: boolean;
  shutterSound: boolean;
}
const PREFS_KEY = "stap.prefs";
const DEFAULT_PREFS: Prefs = { onion: 2, onionOpacity: 0.35, guides: { thirds: false, centre: false, safe: false }, hold: 1, mirror: false, soundShutter: false, shutterSound: true };
function loadPrefs(): Prefs {
  try { return { ...DEFAULT_PREFS, ...JSON.parse(localStorage.getItem(PREFS_KEY) || "{}") }; } catch { return { ...DEFAULT_PREFS }; }
}

interface State {
  open: OpenProject | null;
  project: Project | null;
  canUndo: boolean;
  canRedo: boolean;
  mode: Mode;
  /** current output frame (playhead) */
  t: number;
  selected: string | null; // clip id
  playing: boolean;
  prefs: Prefs;
  showOriginal: boolean;
  /** capture latencies (ms), most recent last */
  latencies: number[];
}

export const useStore = create<State>(() => ({
  open: null, project: null, canUndo: false, canRedo: false, mode: "shoot", t: 0, selected: null, playing: false,
  prefs: loadPrefs(), showOriginal: false, latencies: [],
}));
const S = () => useStore.getState();
const patch = (p: Partial<State>) => useStore.setState(p);

function sync() {
  const j = S().open?.journal;
  if (!j) return;
  const p = j.state;
  const sel = S().selected;
  const exists = sel && p.tracks.some((tr) => tr.clips.some((c) => c.id === sel));
  patch({ project: p, canUndo: j.canUndo, canRedo: j.canRedo, t: Math.min(S().t, duration(p) - 1), selected: exists ? sel : null });
}

export async function load(pid: string) {
  await close();
  const open = await openProject(pid);
  patch({ open, mode: open.journal.state.frames.length ? "film" : "shoot", t: Math.max(0, duration(open.journal.state) - 1), selected: null, playing: false, showOriginal: false });
  sync();
}
export async function close() {
  const o = S().open;
  patch({ open: null, project: null, playing: false });
  if (o) await o.close();
}

export function commit(op: Op, label: string) {
  const j = S().open?.journal;
  if (!j) return;
  j.commit(op, label);
  sync();
}
export function undo() { S().open?.journal.undo(); sync(); }
export function redo() { S().open?.journal.redo(); sync(); }
export const flush = () => S().open?.flush();

export function setPrefs(p: Partial<Prefs>) {
  const prefs = { ...S().prefs, ...p };
  patch({ prefs });
  try { localStorage.setItem(PREFS_KEY, JSON.stringify(prefs)); } catch {}
}
export const setMode = (mode: Mode) => patch({ mode, playing: false, selected: mode === "draw" || mode === "sound" ? S().selected : null });
export const setT = (t: number) => { const p = S().project; patch({ t: p ? Math.max(0, Math.min(duration(p) - 1, t)) : 0 }); };
export const select = (id: string | null) => patch({ selected: id });
export const setPlaying = (playing: boolean) => patch({ playing });
export const setShowOriginal = (showOriginal: boolean) => patch({ showOriginal });
export function logLatency(ms: number) { patch({ latencies: [...S().latencies.slice(-199), ms] }); }

// ---- frames ----

/** add a captured frame at the end (or after the playhead in film mode) */
export function addFrame(f: Frame, sizeFromCamera?: { w: number; h: number }) {
  const p = S().project!;
  const ops: Op[] = [];
  if (!p.frames.length && sizeFromCamera && (!p.shape || p.shape === "auto")) {
    // an "auto" film takes the shape of the first picture
    const { w, h } = sizeFor(sizeFromCamera.w, sizeFromCamera.h);
    if (w !== p.width || h !== p.height) ops.push(set(["width"], w), set(["height"], h));
  }
  ops.push(ins(["frames"], p.frames.length, f));
  commit(ops.length === 1 ? ops[0] : batch(...ops), "shoot");
  setT(frameStarts(S().project!.frames)[S().project!.frames.length - 1]);
}

/** the film's size for a camera picture of w×h: the same shape, at most 1920 on the long side */
export function sizeFor(w: number, h: number) {
  const k = Math.min(1, 1920 / Math.max(w, h));
  return { w: Math.round((w * k) / 2) * 2, h: Math.round((h * k) / 2) * 2 };
}

/** choose the film's shape. Pictures of another shape are cropped to fill it; the originals stay whole */
export function setShape(shape: Shape, camera?: { w: number; h: number }) {
  const p = S().project!;
  let size: { w: number; h: number } | null = null;
  if (shape !== "auto") { const [w, h] = SHAPES[shape]; size = { w, h }; }
  else if (!p.frames.length && camera?.w) size = sizeFor(camera.w, camera.h);
  const ops: Op[] = [set(["shape"], shape)];
  if (size && (size.w !== p.width || size.h !== p.height)) ops.push(set(["width"], size.w), set(["height"], size.h));
  commit(ops.length === 1 ? ops[0] : batch(...ops), "shape");
}

/** before the first picture an "auto" film follows the camera, so turning the phone turns the film */
export function followCamera(camera: { w: number; h: number }) {
  const p = S().project;
  if (!p || p.frames.length || (p.shape && p.shape !== "auto") || !camera.w) return;
  const { w, h } = sizeFor(camera.w, camera.h);
  if (w === p.width && h === p.height) return;
  commitMerged(batch(set(["width"], w), set(["height"], h)), "shape", "follow-camera");
}

// ---- camera angles ----

/** add a camera angle. A film with one camera gets its first angle written down first */
export function addAngle(a: Omit<Angle, "id"> & { id?: string }): string {
  const p = S().project!;
  const angle: Angle = { ...a, id: a.id || uid() };
  if (p.angles?.some((x) => x.id === angle.id)) return angle.id;
  const list = [...anglesOf(p), angle];
  commit(set(["angles"], list), "add angle");
  return angle.id;
}
export function updateAngle(id: string, patchAngle: Partial<Omit<Angle, "id">>) {
  const p = S().project!;
  if (!p.angles?.some((x) => x.id === id)) return;
  commit(set(["angles"], p.angles.map((x) => (x.id === id ? { ...x, ...patchAngle } : x))), "angle");
}
/** remove an angle with its pictures and its cuts. The first angle stays: its pictures are the frames' own */
export function removeAngle(id: string) {
  const p = S().project!;
  const list = anglesOf(p);
  if (list[0].id === id || !list.some((x) => x.id === id)) return;
  const ops: Op[] = [set(["angles"], list.filter((x) => x.id !== id))];
  for (const f of p.frames) if (f.shots?.[id]) { const { [id]: _gone, ...rest } = f.shots; ops.push(set(["frames", "#" + f.id, "shots"], Object.keys(rest).length ? rest : undefined)); }
  if (p.cut?.some((c) => c.angle === id)) { const rest = p.cut.filter((c) => c.angle !== id); ops.push(set(["cut"], rest.length ? rest : undefined)); }
  commit(batch(...ops), "remove angle");
}
/** a picture that arrived late (another device) for a frame that already exists */
export function addShot(frameId: string, angle: string, shot: Shot) {
  const p = S().project!;
  const f = p.frames.find((x) => x.id === frameId);
  if (!f) return;
  commit(set(["frames", "#" + frameId, "shots"], { ...(f.shots || {}), [angle]: shot }), "shot");
}

// ---- the final cut ----

/** from frame i on, show this angle (getting there with a transition). Cutting to the angle already shown removes the cut */
export function setCut(i: number, angle: string, transition: Transition = "cut", len = 6) {
  const p = S().project!;
  const f = p.frames[i];
  if (!f) return;
  const rest = (p.cut || []).filter((c) => c.frame !== f.id);
  const cut: CutPoint = { id: uid(), frame: f.id, angle, transition, len: Math.max(1, Math.min(48, len | 0)) };
  commit(set(["cut"], [...rest, cut]), "cut");
}
export function updateCut(id: string, patchCut: Partial<Omit<CutPoint, "id" | "frame">>, mergeKey?: string) {
  const p = S().project!;
  if (!p.cut?.some((c) => c.id === id)) return;
  commitMerged(set(["cut"], p.cut.map((c) => (c.id === id ? { ...c, ...patchCut } : c))), "cut", mergeKey);
}
export function removeCut(id: string) {
  const p = S().project!;
  if (!p.cut?.some((c) => c.id === id)) return;
  const rest = p.cut.filter((c) => c.id !== id);
  commit(set(["cut"], rest.length ? rest : undefined), "cut");
}

export const currentFrameIndex = () => { const p = S().project; return p ? frameIndexAt(p.frames, S().t) : -1; };

export function deleteFrame(i: number) {
  const p = S().project!;
  if (!p.frames[i]) return;
  commit(del(["frames"], i), "delete frame");
}
export function duplicateFrame(i: number) {
  const p = S().project!;
  const f = p.frames[i];
  if (!f) return;
  // the copy points at the same immutable JPEG: no new file needed
  commit(ins(["frames"], i + 1, { ...f, id: uid() }), "duplicate frame");
}
export function setHold(i: number, hold: number) {
  const p = S().project!;
  const f = p.frames[i];
  if (!f) return;
  commit(set(["frames", "#" + f.id, "hold"], Math.max(1, Math.min(24, hold))), "hold");
}
export function moveFrame(i: number, to: number) {
  const p = S().project!;
  if (to < 0 || to >= p.frames.length || to === i) return;
  commit(mov(["frames"], i, to), "move frame");
}

// ---- tracks and clips ----

export function findClip(p: Project, id: string | null): { track: Track; clip: Clip } | null {
  if (!id) return null;
  for (const track of p.tracks) for (const clip of track.clips) if (clip.id === id) return { track, clip };
  return null;
}

/** add a clip on a new track at the playhead */
export function addClip(type: TrackType, src: ClipSource, len: number, extra: Partial<Clip> = {}, name: string = type) {
  const p = S().project!;
  const clip: Clip = { id: uid(), src, start: S().t, len, offset: 0, speed: 1, transform: { ...IDENTITY }, opacity: 1, ...extra };
  if (len > 0 && type !== "background") clip.start = Math.min(clip.start, Math.max(0, duration(p) - 1));
  const track: Track = { id: uid(), type, name, blend: "normal", opacity: 1, hidden: false, clips: [clip] };
  // sounds go on top of the list (they do not draw); backgrounds go to the bottom
  const index = type === "background" ? 0 : p.tracks.length;
  commit(ins(["tracks"], index, track), `add ${type}`);
  select(clip.id);
  return clip.id;
}

export function updateClip(id: string, patchClip: Partial<Clip>, label = "edit", mergeKey?: string) {
  const p = S().project!;
  const f = findClip(p, id);
  if (!f) return;
  const ops = Object.entries(patchClip).map(([k, v]) => set(["tracks", "#" + f.track.id, "clips", "#" + id, k], v));
  commitMerged(ops.length === 1 ? ops[0] : batch(...ops), label, mergeKey);
}
export function updateTrack(trackId: string, patchTrack: Partial<Track>, label = "edit", mergeKey?: string) {
  const ops = Object.entries(patchTrack).map(([k, v]) => set(["tracks", "#" + trackId, k], v));
  commitMerged(ops.length === 1 ? ops[0] : batch(...ops), label, mergeKey);
}
export function deleteClip(id: string) {
  const p = S().project!;
  const f = findClip(p, id);
  if (!f) return;
  const ti = p.tracks.indexOf(f.track);
  // a track with one clip goes with it
  if (f.track.clips.length === 1 && f.track.type !== "camera") commit(del(["tracks"], ti), "delete");
  else commit(del(["tracks", "#" + f.track.id, "clips"], f.track.clips.indexOf(f.clip)), "delete");
  select(null);
}
export function moveTrack(trackId: string, dir: -1 | 1) {
  const p = S().project!;
  const i = p.tracks.findIndex((t) => t.id === trackId);
  const j = i + dir;
  if (i < 0 || j < 0 || j >= p.tracks.length) return;
  commit(mov(["tracks"], i, j), "reorder");
}

/**
 * Slider drags and nudges send many small edits. Edits with the same mergeKey within a short time become
 * one undo step: the previous one is undone (silently, as a journal record) and replaced by the combined edit.
 */
let lastMerge: { key: string; at: number; first: Op | null } | null = null;
function commitMerged(op: Op, label: string, key?: string) {
  const j = S().open?.journal;
  if (!j) return;
  if (key && lastMerge && lastMerge.key === key && performance.now() - lastMerge.at < 1200 && j.undoLabel === label) {
    j.undo();
    j.commit(op, label);
  } else j.commit(op, label);
  lastMerge = key ? { key, at: performance.now(), first: op } : null;
  sync();
}

export function setProjectField<K extends keyof Project>(k: K, v: Project[K], label = String(k), mergeKey?: string) {
  commitMerged(set([k as string], v), label, mergeKey);
}
export function setMatte(patchMatte: Partial<Project["matte"]>, mergeKey?: string) {
  const p = S().project!;
  commitMerged(set(["matte"], { ...p.matte, ...patchMatte }), "matte", mergeKey);
}
export function setMatteParams(patchParams: Partial<Project["matte"]["params"]>, mergeKey?: string) {
  const p = S().project!;
  commitMerged(set(["matte", "params"], { ...p.matte.params, ...patchParams }), "matte", mergeKey);
}
