// Audio in: recordings are Opus mono at 48 kbps (MediaRecorder). Uploads above 5 MB are decoded
// with an OfflineAudioContext (mono, 48 kHz) and re-encoded to Opus at 64 kbps with WebCodecs.
import { ArrayBufferTarget, Muxer } from "webm-muxer";
import { putAsset } from "./db";
import type { Asset } from "./types";
import { isQuotaOrMemory, uid } from "./util";
import { MemoryError } from "./assets";

export const REENCODE_ABOVE = 5 * 1024 * 1024;

function recorderMime() {
  for (const m of ["audio/webm;codecs=opus", "audio/ogg;codecs=opus", "audio/mp4;codecs=opus", "audio/mp4"]) {
    if (typeof MediaRecorder !== "undefined" && MediaRecorder.isTypeSupported(m)) return m;
  }
  return "";
}

export interface Recording { stop: () => Promise<Blob>; cancel: () => void; stream: MediaStream; started: number }

export async function startRecording(): Promise<Recording> {
  const stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true } });
  const mimeType = recorderMime();
  const rec = new MediaRecorder(stream, { ...(mimeType ? { mimeType } : {}), audioBitsPerSecond: 48_000 });
  const parts: Blob[] = [];
  rec.ondataavailable = (e) => e.data.size && parts.push(e.data);
  rec.start(1000);
  const end = () => stream.getTracks().forEach((t) => t.stop());
  return {
    stream,
    started: performance.now(),
    stop: () => new Promise<Blob>((res) => {
      rec.onstop = () => { end(); res(new Blob(parts, { type: rec.mimeType || mimeType || "audio/webm" })); };
      rec.stop();
    }),
    cancel: () => { try { rec.stop(); } catch {} end(); },
  };
}

async function duration(blob: Blob): Promise<number> {
  return new Promise((res) => {
    const a = document.createElement("audio");
    const url = URL.createObjectURL(blob);
    a.preload = "metadata"; a.src = url;
    const done = (d: number) => { URL.revokeObjectURL(url); res(Number.isFinite(d) ? d * 1000 : 0); };
    a.onloadedmetadata = () => {
      if (a.duration === Infinity) {           // Chrome's MediaRecorder WebM has no duration until you seek
        a.currentTime = 1e9;
        a.ontimeupdate = () => { a.ontimeupdate = null; done(a.duration); };
      } else done(a.duration);
    };
    a.onerror = () => done(0);
  });
}

// WebCodecs audio types are not in this TypeScript lib yet
const AudioEncoder = (globalThis as any).AudioEncoder;
const AudioData = (globalThis as any).AudioData;

async function reencode(blob: Blob): Promise<Blob | null> {
  if (typeof AudioEncoder === "undefined" || typeof OfflineAudioContext === "undefined") return null;
  const support = await AudioEncoder.isConfigSupported({ codec: "opus", sampleRate: 48000, numberOfChannels: 1, bitrate: 64_000 }).catch(() => null);
  if (!support?.supported) return null;
  const ctx = new OfflineAudioContext(1, 48000, 48000);
  const decoded = await ctx.decodeAudioData(await blob.arrayBuffer());
  const off = new OfflineAudioContext(1, Math.ceil(decoded.duration * 48000), 48000);
  const src = off.createBufferSource();
  src.buffer = decoded;
  src.connect(off.destination);
  src.start();
  const mono = await off.startRendering();
  const muxer = new Muxer({ target: new ArrayBufferTarget(), audio: { codec: "A_OPUS", numberOfChannels: 1, sampleRate: 48000 } });
  const enc = new AudioEncoder({ output: (c: any, m: any) => muxer.addAudioChunk(c, m), error: (e: any) => { throw e; } });
  enc.configure({ codec: "opus", sampleRate: 48000, numberOfChannels: 1, bitrate: 64_000 });
  const data = mono.getChannelData(0), step = 48000;     // one second per AudioData
  for (let i = 0; i < data.length; i += step) {
    const frame = data.subarray(i, Math.min(data.length, i + step));
    enc.encode(new AudioData({ format: "f32", sampleRate: 48000, numberOfFrames: frame.length, numberOfChannels: 1, timestamp: Math.round((i / 48000) * 1e6), data: frame.slice() }));
  }
  await enc.flush();
  enc.close();
  muxer.finalize();
  return new Blob([muxer.target.buffer], { type: "audio/webm" });
}

export async function importAudio(blob: Blob, bookId: string, fromRecorder: boolean): Promise<{ asset: Asset; reencoded: boolean }> {
  let out = blob, reencoded = false;
  if (!fromRecorder && blob.size > REENCODE_ABOVE) {
    try {
      const r = await reencode(blob);
      if (r && r.size < blob.size) { out = r; reencoded = true; }
    } catch (e) { if (isQuotaOrMemory(e)) throw new MemoryError(e); }
  }
  const asset: Asset = { id: uid(), bookId, kind: "audio", blob: out, mime: out.type || "audio/webm", altText: "", bytes: out.size, w: 0, h: 0, durationMs: await duration(out) };
  try { await putAsset(asset); } catch (e) { if (isQuotaOrMemory(e)) throw new MemoryError(e); throw e; }
  return { asset, reencoded };
}
