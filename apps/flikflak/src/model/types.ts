// The project model. Everything here is plain JSON so it can be journaled, snapshotted to
// manifest.json and diffed. Binaries never live here: only OPFS paths to them.

export type Id = string;

/** a camera still. The JPEG at `file` is immutable once written. */
export interface Frame {
  id: Id;
  file: string; // OPFS path, projects/{pid}/frames/{id}.jpg
  w: number;
  h: number;
  at: number; // capture time (ms since epoch)
  hold: number; // how many output frames this still is shown for (1 = "on ones", 2 = "on twos")
  /** a still from the second camera taken at the same moment, used by a "live camera" background */
  bg?: string;
}

export interface Plate {
  id: Id;
  file: string;
  w: number;
  h: number;
  at: number;
}

export type AssetKind = "image" | "video" | "audio";
export interface Asset {
  id: Id;
  kind: AssetKind;
  name: string;
  file: string;
  mime: string;
  w?: number;
  h?: number;
  duration?: number; // seconds, for video and audio
  fps?: number;
}

export type Blend = "normal" | "over" | "screen" | "multiply" | "add";

export interface Transform {
  x: number; // offset of the layer centre from the canvas centre, in canvas pixels
  y: number;
  scale: number; // 1 = "fit the canvas" for camera/image/video, 1 = natural size for text/shapes
  rot: number; // degrees
  flipX?: boolean;
}

export type ShapeKind = "rect" | "ellipse" | "star" | "heart" | "speech" | "thought" | "shout";
export type FontKey = "round" | "hand" | "comic" | "mono";

export type ClipSource =
  | { kind: "frames" } // the camera frames, in order
  | { kind: "asset"; id: Id }
  | { kind: "solid"; color: string }
  | { kind: "gradient"; a: string; b: string; angle: number }
  | { kind: "plate" } // the clean plate (or median of plates)
  | { kind: "cam2" } // the second camera still taken with each frame
  | { kind: "text"; text: string; font: FontKey; size: number; color: string; outline?: string; box?: ShapeKind; fill?: string }
  | { kind: "shape"; shape: ShapeKind; w: number; h: number; fill: string; stroke?: string };

export type AudioFx = "none" | "robot" | "alien" | "echo";

export interface Clip {
  id: Id;
  src: ClipSource;
  start: number; // first output frame this clip covers
  len: number; // number of output frames (for "frames" clips this follows the camera frames)
  offset: number; // where in the source to start, in seconds (video/audio) — trim-in
  speed: number; // 1 = normal; video/audio only
  freeze?: number; // seconds into the source to hold (video only)
  loop?: boolean; // loop a short source to fill the clip
  transform: Transform;
  opacity: number; // 0..1
  // audio
  volume?: number; // 0..2
  fadeIn?: number; // seconds
  fadeOut?: number;
  fx?: AudioFx;
}

export type TrackType = "camera" | "plate" | "background" | "overlay-video" | "image" | "text" | "effect" | "audio";

export interface Track {
  id: Id;
  type: TrackType;
  name: string;
  blend: Blend;
  opacity: number;
  hidden: boolean;
  muted?: boolean;
  /** cut the subject out of this track with the project matte (camera tracks) */
  keyed?: boolean;
  clips: Clip[];
}

export type MatteSource = "plate" | "chroma" | "ml";
export interface MatteParams {
  // plate diff
  plateThreshold: number; // 0..1 distance where alpha starts
  plateSoftness: number;
  // chroma
  keyColor: string; // #rrggbb
  tolerance: number; // 0..1 CbCr distance
  softness: number;
  despill: number; // 0..1
  // shared refinement
  erode: number; // px at 1080p
  feather: number; // px at 1080p
  refine: boolean; // guided filter
  lightWrap: number; // 0..1
  // ml
  model: "fast" | "best";
}

export interface MatteSettings {
  /** "auto" picks a source with the heuristic in matte/auto.ts; anything else is a manual override */
  mode: "off" | "auto" | MatteSource;
  /** what auto picked last, with the reasons, so it can be shown and logged */
  decided?: { source: MatteSource; why: string; at: number };
  params: MatteParams;
}

/** the film's shape. "auto" follows the camera until the first picture, then stays */
export type Shape = "auto" | "landscape" | "portrait" | "square";
export const SHAPES: Record<Exclude<Shape, "auto">, [number, number]> = { landscape: [1920, 1080], portrait: [1080, 1920], square: [1440, 1440] };

export interface Project {
  v: 1;
  id: Id;
  name: string;
  fps: number;
  width: number;
  height: number;
  shape?: Shape; // missing = "auto"
  created: number;
  frames: Frame[];
  plates: Plate[];
  /** median of up to 5 plates (object removal), if made */
  plateMedian?: string;
  assets: Asset[];
  tracks: Track[]; // bottom to top
  matte: MatteSettings;
}

export const DEFAULT_MATTE: MatteParams = {
  plateThreshold: 0.08,
  plateSoftness: 0.08,
  keyColor: "#00b140",
  tolerance: 0.14,
  softness: 0.1,
  despill: 0.7,
  erode: 2,
  feather: 1,
  refine: true,
  lightWrap: 0.35,
  model: "fast",
};

export const IDENTITY: Transform = { x: 0, y: 0, scale: 1, rot: 0 };
