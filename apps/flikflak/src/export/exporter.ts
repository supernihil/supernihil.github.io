// Main-thread side of exporting: mixes the soundtrack (OfflineAudioContext lives only on the main thread),
// then hands the render to the export worker and reports progress.
import { only2d } from "../render/preview";
import { client } from "../lib/rpc";
import type { ExportHandlers, ExportJob, Format } from "./export.worker";
import ExportWorker from "./export.worker?worker";
import { mixdown } from "../audio/engine";
import { duration, resolveAudio, soloAngle } from "../model/resolve";
import type { Project } from "../model/types";
import { readFile } from "../storage/opfs-core";

export type { Format };
export interface ExportProgress { stage: "audio" | "matte" | "encode" | "mux"; done: number; total: number; eta: number }

let c: ReturnType<typeof client<ExportHandlers>> | null = null;
let onProgress: ((p: ExportProgress & { job: string }) => void) | null = null;
function w() {
  if (!c) {
    c = client<ExportHandlers>(new ExportWorker(), (e) => { if (e?.event === "progress") onProgress?.(e); });
    if (only2d()) c.call("only2d", [true]);
  }
  return c;
}

/** a job id that stays the same for the same film, format and size, so an interrupted render can resume */
/** `view`: "" for the edited film, else the angle whose pictures alone are saved */
export const jobId = (format: Format, height: number, view = "") => `${format}-${height}${view ? "-" + view : ""}`;

export async function runExport(p: Project, format: Format, height: number, progress: (x: ExportProgress) => void, hevc = false, view = ""): Promise<File> {
  const id = jobId(format, height, view);
  if (view) p = soloAngle(p, view);
  onProgress = (e) => { if (e.job === id) progress(e); };
  let audio: ExportJob["audio"] = null;
  if (format === "mp4" || format === "webm") {
    const events = resolveAudio(p);
    if (events.length) {
      progress({ stage: "audio", done: 0, total: 1, eta: 0 });
      const buf = await mixdown(events, duration(p) / p.fps);
      audio = { channels: [buf.getChannelData(0).slice(), buf.getChannelData(1).slice()], sampleRate: buf.sampleRate };
    }
  }
  const path = await w().call("run", [{ id, project: p, format, height, audio, hevc }], audio ? audio.channels.map((x) => x.buffer) : []);
  const f = await readFile(path);
  if (!f) throw new Error("export missing");
  const ext = path.split(".").pop()!;
  const type = { mp4: "video/mp4", webm: "video/webm", gif: "image/gif", zip: "application/zip", pdf: "application/pdf" }[ext] || "application/octet-stream";
  // a copy in memory: the OPFS file is only a reference, and the export folder is cleaned up right after
  return new File([await f.arrayBuffer()], `${p.name}.${ext}`, { type });
}

export const cancelExport = (format: Format, height: number, view = "") => w().call("cancel", [jobId(format, height, view)]);
export const checkpointOf = (pid: string, format: Format, height: number, view = "") => w().call("checkpoint", [pid, jobId(format, height, view)]);
export const cleanExport = (pid: string, format: Format, height: number, view = "") => w().call("clean", [pid, jobId(format, height, view)]);
export const projectZipIn = (pid: string, manifest: string, journal: string) => w().call("projectZip", [pid, manifest, journal]);

/** what this device can encode */
export async function capabilities() {
  const ok = async (codec: string) => {
    try { return (await VideoEncoder.isConfigSupported({ codec, width: 1280, height: 720, bitrate: 4e6, framerate: 12 })).supported === true; } catch { return false; }
  };
  const hasCodecs = typeof VideoEncoder !== "undefined";
  return {
    mp4: hasCodecs && ((await ok("avc1.640028")) || (await ok("avc1.42e028"))),
    hevc: hasCodecs && (await ok("hvc1.1.6.L123.B0")),
    webm: hasCodecs && ((await ok("vp09.00.40.08")) || (await ok("vp8"))),
  };
}
