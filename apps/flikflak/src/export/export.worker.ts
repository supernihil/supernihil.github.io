// The export worker. It renders with the same Renderer (same resolver, same compositor) as the preview, at
// full resolution. Video is encoded with WebCodecs; encoded chunks go to OPFS with a checkpoint every 25
// frames, so a render that was cancelled or interrupted resumes from the last checkpoint.
import { force2d } from "../render/compositor";
import { Muxer as Mp4Muxer, StreamTarget as Mp4Target } from "mp4-muxer";
import { Muxer as WebmMuxer, StreamTarget as WebmTarget } from "webm-muxer";
import { GIFEncoder, quantize, applyPalette } from "gifenc";
import { Zip, ZipPassThrough } from "fflate";
import { PDFDocument, rgb, StandardFonts } from "pdf-lib";
import { serve } from "../lib/rpc";
import { duration, resolveFrame, type ResolveOpts } from "../model/resolve";
import type { Project } from "../model/types";
import { fileHandle, list, readFile, remove, writeFile } from "../storage/opfs-core";
import { MattePool, Renderer } from "../render/renderer";

export type Format = "mp4" | "webm" | "gif" | "png" | "pdf";
export interface ExportJob {
  id: string;
  project: Project;
  format: Format;
  height: number; // output height (width follows the project aspect)
  /** mixed-down soundtrack (planar), video formats only */
  audio?: { channels: Float32Array[]; sampleRate: number } | null;
  /** H.265 instead of H.264 for mp4, when the device can encode it */
  hevc?: boolean;
}
interface Checkpoint {
  frame: number; // frames done (a multiple of 25, or the end)
  bytes: number; // valid length of chunks.bin
  chunks: { o: number; n: number; ts: number; d: number; k: boolean }[];
  config: any; // decoder config of the first chunk, description base64
  codec: string;
  w: number;
  h: number;
}

const CHECK_EVERY = 25;
const post = (m: any) => (self as any).postMessage(m);
let cancelled = new Set<string>();
let pool: MattePool | null = null;

const b64 = (u: Uint8Array) => { let s = ""; for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode(...u.subarray(i, i + 0x8000)); return btoa(s); };
const unb64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
const even = (n: number) => Math.max(2, Math.round(n / 2) * 2);
/** output size for a film whose short side is `short` pixels (1080p portrait is 1080×1920) */
function sized(p: Project, short: number) {
  const k = short / Math.min(p.width, p.height);
  return { w: even(p.width * k), h: even(p.height * k) };
}
const dir = (j: ExportJob) => `projects/${j.project.id}/export/${j.id}`;

/** a writer for one OPFS file at arbitrary positions (muxers seek back to patch headers) */
async function openOut(path: string) {
  const h: any = await fileHandle(path, true);
  const ah = await h.createSyncAccessHandle();
  ah.truncate(0);
  return { write: (data: Uint8Array, at: number) => { ah.write(data, { at }); }, close: () => { ah.flush(); ah.close(); } };
}

function check(j: ExportJob) { if (cancelled.has(j.id)) throw Object.assign(new Error("cancelled"), { name: "AbortError" }); }

class Eta {
  private times: number[] = [];
  private last = performance.now();
  tick() { const now = performance.now(); this.times.push(now - this.last); this.last = now; if (this.times.length > 20) this.times.shift(); }
  left(n: number) { const avg = this.times.reduce((a, b) => a + b, 0) / Math.max(1, this.times.length); return (avg * n) / 1000; }
}

function makeRenderer(w: number, h: number) {
  pool ??= new MattePool(Math.max(1, Math.min(4, (navigator.hardwareConcurrency || 4) - 2)));
  return new Renderer(new OffscreenCanvas(w, h), pool, 16);
}

/** pass 1: compute and cache every full-quality matte before encoding starts */
async function mattePass(j: ExportJob, r: Renderer, opts: ResolveOpts, total: number) {
  const refs = new Map<string, any>();
  for (let t = 0; t < total; t++) for (const n of resolveFrame(j.project, t, opts)) if (n.matte) refs.set(n.matte.key, n.matte);
  if (!refs.size) return;
  let i = 0;
  const eta = new Eta();
  for (const ref of refs.values()) {
    check(j);
    await r.matte(ref, 3); // more refinement iterations than the preview
    eta.tick();
    i++;
    post({ event: "progress", job: j.id, stage: "matte", done: i, total: refs.size, eta: eta.left(refs.size - i) });
  }
}

async function chooseVideo(j: ExportJob, w: number, h: number, fps: number) {
  const bitrate = Math.round(w * h * fps * 0.12);
  const tries: { codec: string; mux: string }[] =
    j.format === "webm" ? [{ codec: "vp09.00.40.08", mux: "V_VP9" }, { codec: "vp8", mux: "V_VP8" }]
    : [...(j.hevc ? [{ codec: "hvc1.1.6.L123.B0", mux: "hevc" }] : []), { codec: "avc1.640028", mux: "avc" }, { codec: "avc1.64002a", mux: "avc" }, { codec: "avc1.640032", mux: "avc" }, { codec: "avc1.4d0028", mux: "avc" }, { codec: "avc1.42e028", mux: "avc" }];
  for (const t of tries) {
    for (const hardwareAcceleration of ["prefer-hardware", "no-preference"] as const) {
      const config: VideoEncoderConfig = { codec: t.codec, width: w, height: h, bitrate, framerate: fps, hardwareAcceleration, latencyMode: "quality", ...(t.mux === "avc" ? { avc: { format: "avc" } } : {}) } as any;
      try { if ((await VideoEncoder.isConfigSupported(config)).supported) return { config, mux: t.mux }; } catch {}
    }
  }
  throw new Error(`this device cannot encode ${j.format.toUpperCase()} video`);
}

async function video(j: ExportJob) {
  const p = j.project, fps = p.fps;
  const { w, h } = sized(p, j.height);
  const total = duration(p);
  const opts: ResolveOpts = { width: w, height: h, quality: "export" };
  const r = makeRenderer(w, h);
  r.setProject(p);
  try {
    await mattePass(j, r, opts, total);
    const { config, mux } = await chooseVideo(j, w, h, fps);
    // resume from the last checkpoint if there is one for this job
    const idxPath = `${dir(j)}/index.json`, binPath = `${dir(j)}/chunks.bin`;
    let cp: Checkpoint = { frame: 0, bytes: 0, chunks: [], config: null, codec: config.codec, w, h };
    const prev = await readFile(idxPath);
    if (prev) { const c = JSON.parse(await prev.text()) as Checkpoint; if (c.codec === config.codec && c.w === w && c.h === h) cp = c; }
    const bh: any = await fileHandle(binPath, true);
    const bin = await bh.createSyncAccessHandle();
    bin.truncate(cp.bytes); // drop anything written after the checkpoint
    let bytes = cp.bytes;
    let err: any = null;
    const enc = new VideoEncoder({
      output: (chunk, meta) => {
        const data = new Uint8Array(chunk.byteLength);
        chunk.copyTo(data);
        bin.write(data, { at: bytes });
        cp.chunks.push({ o: bytes, n: data.length, ts: chunk.timestamp, d: chunk.duration || Math.round(1e6 / fps), k: chunk.type === "key" });
        bytes += data.length;
        if (meta?.decoderConfig && !cp.config) {
          const dc: any = { ...meta.decoderConfig };
          if (dc.description) dc.description = b64(new Uint8Array(dc.description instanceof ArrayBuffer ? dc.description : (dc.description as ArrayBufferView).buffer));
          cp.config = dc;
        }
      },
      error: (e) => { err = e; },
    });
    enc.configure(config);
    const eta = new Eta();
    const saveCheckpoint = async (frame: number) => {
      await enc.flush();
      bin.flush();
      cp.frame = frame;
      cp.bytes = bytes;
      await writeFile(idxPath, new Blob([JSON.stringify(cp)]));
    };
    try {
      for (let t = cp.frame; t < total; t++) {
        check(j);
        if (err) throw err;
        await r.render(t, opts, "export", 3);
        const frame = new VideoFrame(r.gl.canvas as OffscreenCanvas, { timestamp: Math.round((t * 1e6) / fps), duration: Math.round(1e6 / fps) });
        // a keyframe at every checkpoint, so a resumed render can start there
        enc.encode(frame, { keyFrame: t % CHECK_EVERY === 0 || t === cp.frame });
        frame.close();
        while (enc.encodeQueueSize > 4) await new Promise((res) => setTimeout(res, 1));
        eta.tick();
        post({ event: "progress", job: j.id, stage: "encode", done: t + 1, total, eta: eta.left(total - t - 1) });
        if ((t + 1) % CHECK_EVERY === 0) await saveCheckpoint(t + 1);
      }
      await saveCheckpoint(total);
    } finally {
      try { enc.close(); } catch {}
      bin.flush();
      bin.close();
    }
    if (err) throw err;
    post({ event: "progress", job: j.id, stage: "mux", done: 0, total: 1, eta: 0 });
    const out = `${dir(j)}/film.${j.format}`;
    await muxVideo(j, cp, mux, binPath, out);
    return out;
  } finally { r.close(); }
}

async function encodeAudio(j: ExportJob, codec: "aac" | "opus") {
  const a = j.audio;
  if (!a) return null;
  const chunks: { data: Uint8Array; ts: number; d: number; meta?: EncodedAudioChunkMetadata }[] = [];
  const config: AudioEncoderConfig = { codec: codec === "aac" ? "mp4a.40.2" : "opus", sampleRate: a.sampleRate, numberOfChannels: a.channels.length, bitrate: 160_000 };
  if (!(await AudioEncoder.isConfigSupported(config).catch(() => ({ supported: false }))).supported) return null;
  let err: any = null;
  const enc = new AudioEncoder({
    output: (c, meta) => { const d = new Uint8Array(c.byteLength); c.copyTo(d); chunks.push({ data: d, ts: c.timestamp, d: c.duration || 0, meta }); },
    error: (e) => { err = e; },
  });
  enc.configure(config);
  const n = a.channels[0].length, step = a.sampleRate; // one second per AudioData
  for (let o = 0; o < n; o += step) {
    const len = Math.min(step, n - o);
    const planar = new Float32Array(len * a.channels.length);
    a.channels.forEach((c, i) => planar.set(c.subarray(o, o + len), i * len));
    const ad = new AudioData({ format: "f32-planar", sampleRate: a.sampleRate, numberOfFrames: len, numberOfChannels: a.channels.length, timestamp: Math.round((o * 1e6) / a.sampleRate), data: planar });
    enc.encode(ad);
    ad.close();
  }
  await enc.flush();
  enc.close();
  if (err) throw err;
  return { chunks, codec };
}

async function muxVideo(j: ExportJob, cp: Checkpoint, mux: string, binPath: string, out: string) {
  const bin = new Uint8Array(await (await readFile(binPath))!.arrayBuffer());
  const config = { ...cp.config };
  if (typeof config.description === "string") config.description = unb64(config.description);
  const o = await openOut(out);
  try {
    if (j.format === "mp4") {
      // AAC where the device encodes it; Opus in MP4 otherwise (plays in all current browsers)
      const audio = (await encodeAudio(j, "aac")) || (await encodeAudio(j, "opus"));
      const m = new Mp4Muxer({
        target: new Mp4Target({ onData: o.write }),
        video: { codec: mux as any, width: cp.w, height: cp.h, frameRate: j.project.fps },
        ...(audio ? { audio: { codec: audio.codec, numberOfChannels: j.audio!.channels.length, sampleRate: j.audio!.sampleRate } } : {}),
        fastStart: false,
        firstTimestampBehavior: "offset",
      });
      cp.chunks.forEach((c, i) => m.addVideoChunkRaw(bin.subarray(c.o, c.o + c.n), c.k ? "key" : "delta", c.ts, c.d, i === 0 ? { decoderConfig: config } : undefined));
      audio?.chunks.forEach((c, i) => m.addAudioChunkRaw(c.data, "key", c.ts, c.d, i === 0 ? c.meta : undefined));
      m.finalize();
    } else {
      const audio = await encodeAudio(j, "opus");
      const m = new WebmMuxer({
        target: new WebmTarget({ onData: o.write }),
        video: { codec: mux, width: cp.w, height: cp.h, frameRate: j.project.fps },
        ...(audio ? { audio: { codec: "A_OPUS", numberOfChannels: j.audio!.channels.length, sampleRate: j.audio!.sampleRate } } : {}),
        firstTimestampBehavior: "offset",
      });
      cp.chunks.forEach((c, i) => m.addVideoChunkRaw(bin.subarray(c.o, c.o + c.n), c.k ? "key" : "delta", c.ts, i === 0 ? { decoderConfig: config } : undefined));
      audio?.chunks.forEach((c, i) => m.addAudioChunkRaw(c.data, "key", c.ts, i === 0 ? c.meta : undefined));
      m.finalize();
    }
  } finally { o.close(); }
}

async function gif(j: ExportJob) {
  const p = j.project;
  const { w, h } = sized(p, Math.min(j.height, 480));
  const total = duration(p);
  const opts: ResolveOpts = { width: w, height: h, quality: "export" };
  const r = makeRenderer(w, h);
  r.setProject(p);
  try {
    await mattePass(j, r, opts, total);
    const enc = GIFEncoder();
    const eta = new Eta();
    const delay = Math.round(1000 / p.fps);
    for (let t = 0; t < total; t++) {
      check(j);
      await r.render(t, opts, "export", 3);
      const px = r.gl.read();
      const palette = quantize(px, 256, { format: "rgb565" });
      enc.writeFrame(applyPalette(px, palette, "rgb565"), w, h, { palette, delay, repeat: 0 });
      eta.tick();
      post({ event: "progress", job: j.id, stage: "encode", done: t + 1, total, eta: eta.left(total - t - 1) });
    }
    enc.finish();
    const out = `${dir(j)}/film.gif`;
    await writeFile(out, new Blob([enc.bytes()]));
    return out;
  } finally { r.close(); }
}

/** a zip written straight to OPFS as it is produced */
async function zipTo(out: string, fill: (add: (name: string, data: Uint8Array) => void) => Promise<void>) {
  const o = await openOut(out);
  let pos = 0;
  let fail: any = null;
  const zip = new Zip((e, chunk) => { if (e) fail = e; else { o.write(chunk, pos); pos += chunk.length; } });
  const add = (name: string, data: Uint8Array) => { const f = new ZipPassThrough(name); zip.add(f); f.push(data, true); };
  try { await fill(add); zip.end(); } finally { o.close(); }
  if (fail) throw fail;
}

async function png(j: ExportJob) {
  const p = j.project;
  const { w, h } = sized(p, j.height);
  const total = duration(p);
  const opts: ResolveOpts = { width: w, height: h, quality: "export" };
  const r = makeRenderer(w, h);
  r.setProject(p);
  const out = `${dir(j)}/frames.zip`;
  try {
    await mattePass(j, r, opts, total);
    const eta = new Eta();
    await zipTo(out, async (add) => {
      for (let t = 0; t < total; t++) {
        check(j);
        await r.render(t, opts, "alpha", 3);
        const blob = await (r.gl.canvas as OffscreenCanvas).convertToBlob({ type: "image/png" });
        add(`${String(t + 1).padStart(5, "0")}.png`, new Uint8Array(await blob.arrayBuffer()));
        eta.tick();
        post({ event: "progress", job: j.id, stage: "encode", done: t + 1, total, eta: eta.left(total - t - 1) });
      }
    });
    return out;
  } finally { r.close(); }
}

/** a printable flipbook: A4 pages of numbered frames with a glue strip on the left and dashed cut lines */
async function pdf(j: ExportJob) {
  const p = j.project;
  const total = duration(p);
  // cells: 340 pt wide for a landscape film, 330 pt tall for a portrait one (points)
  const land = p.width >= p.height;
  const cellW = land ? 340 : Math.round((330 * p.width) / p.height), cellH = land ? Math.round((cellW * p.height) / p.width) : 330;
  const strip = 70; // glue/hold strip, points
  const pageW = 595.28, pageH = 841.89, margin = 28;
  const cols = Math.max(1, Math.floor((pageW - 2 * margin) / (cellW + strip)));
  const rows = Math.max(1, Math.floor((pageH - 2 * margin) / (cellH + 8)));
  const cell = sized(p, 540);
  const opts: ResolveOpts = { width: cell.w, height: cell.h, quality: "export" };
  const r = makeRenderer(opts.width, opts.height);
  r.setProject(p);
  try {
    await mattePass(j, r, opts, total);
    const doc = await PDFDocument.create();
    doc.setTitle(p.name);
    doc.setCreator("FlikFlak");
    const font = await doc.embedFont(StandardFonts.HelveticaBold);
    const perPage = cols * rows;
    const eta = new Eta();
    let page = doc.addPage([pageW, pageH]);
    for (let t = 0; t < total; t++) {
      check(j);
      if (t && t % perPage === 0) page = doc.addPage([pageW, pageH]);
      const i = t % perPage, c = i % cols, rr = Math.floor(i / cols);
      const x = margin + c * (cellW + strip), y = pageH - margin - (rr + 1) * (cellH + 8);
      await r.render(t, opts, "export", 3);
      const blob = await (r.gl.canvas as OffscreenCanvas).convertToBlob({ type: "image/jpeg", quality: 0.88 });
      const img = await doc.embedJpg(new Uint8Array(await blob.arrayBuffer()));
      page.drawRectangle({ x, y, width: strip, height: cellH, color: rgb(0.95, 0.93, 0.88) });
      page.drawText(String(t + 1), { x: x + 10, y: y + cellH / 2 - 6, size: 16, font, color: rgb(0.45, 0.4, 0.35) });
      page.drawImage(img, { x: x + strip, y, width: cellW, height: cellH });
      page.drawRectangle({ x, y, width: strip + cellW, height: cellH, borderColor: rgb(0.6, 0.6, 0.6), borderWidth: 0.6, borderDashArray: [4, 3] });
      eta.tick();
      post({ event: "progress", job: j.id, stage: "encode", done: t + 1, total, eta: eta.left(total - t - 1) });
    }
    const out = `${dir(j)}/flipbook.pdf`;
    await writeFile(out, new Blob([await doc.save()]));
    return out;
  } finally { r.close(); }
}

const handlers = {
  only2d(on: boolean) { force2d(on); return true; },
  async run(j: ExportJob) {
    cancelled.delete(j.id);
    if (j.format === "mp4" || j.format === "webm") return video(j);
    if (j.format === "gif") return gif(j);
    if (j.format === "png") return png(j);
    return pdf(j);
  },
  cancel(id: string) { cancelled.add(id); return true; },
  /** checkpoint state of a job, if it can be resumed */
  async checkpoint(pid: string, id: string) {
    const f = await readFile(`projects/${pid}/export/${id}/index.json`);
    if (!f) return null;
    const c = JSON.parse(await f.text()) as Checkpoint;
    return { frame: c.frame, codec: c.codec, w: c.w, h: c.h };
  },
  /** a whole project as a zip: manifest, journal and every original file (caches are rebuilt on import) */
  async projectZip(pid: string, manifest: string, journal: string) {
    const files = (await list(`projects/${pid}`)).filter((f) => !/\/(cache|export)\//.test(f.path) && !f.path.endsWith("manifest.json"));
    const out = `projects/${pid}/export/project.zip`;
    const enc = new TextEncoder();
    await zipTo(out, async (add) => {
      add("stap.json", enc.encode(manifest));
      add("journal.json", enc.encode(journal));
      for (const f of files) {
        const file = await readFile(f.path);
        if (file) add(f.path.split("/").slice(2).join("/"), new Uint8Array(await file.arrayBuffer()));
      }
    });
    return out;
  },
  async clean(pid: string, id: string) { await remove(`projects/${pid}/export/${id}`, true); return true; },
};
export type ExportHandlers = typeof handlers;
serve(handlers);
