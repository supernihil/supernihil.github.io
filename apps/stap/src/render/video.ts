// Frame-accurate reading of MP4/MOV video with mp4box (demux) and WebCodecs VideoDecoder.
// Sources are never re-encoded: trim, speed and freeze are just which frame we ask for.
// @ts-ignore no types
import MP4Box from "mp4box";

interface Sample { data: Uint8Array; ts: number; dur: number; key: boolean } // ts/dur in µs

export class VideoSource {
  private samples: Sample[] = [];
  private config!: VideoDecoderConfig;
  private decoder: VideoDecoder | null = null;
  private pos = -1; // next sample index the decoder will get
  private needKey = true;
  private out = new Map<number, VideoFrame>(); // decoded, by timestamp
  private waiters: { ts: number; res: () => void }[] = [];
  w = 0;
  h = 0;
  duration = 0;
  fps = 30;
  private chain: Promise<unknown> = Promise.resolve();

  static async open(buf: ArrayBuffer): Promise<VideoSource> {
    const v = new VideoSource();
    await v.demux(buf);
    return v;
  }

  private demux(buf: ArrayBuffer) {
    return new Promise<void>((resolve, reject) => {
      const file = MP4Box.createFile();
      let track: any;
      file.onError = (e: any) => reject(new Error(String(e)));
      file.onReady = (info: any) => {
        track = info.videoTracks[0];
        if (!track) { reject(new Error("no video track")); return; }
        const entry = file.getTrackById(track.id).mdia.minf.stbl.stsd.entries[0];
        const box = entry.avcC || entry.hvcC || entry.vpcC || entry.av1C;
        let description: Uint8Array | undefined;
        if (box) {
          const ds = new MP4Box.DataStream(undefined, 0, MP4Box.DataStream.BIG_ENDIAN);
          box.write(ds);
          description = new Uint8Array(ds.buffer, 8);
        }
        this.config = { codec: track.codec.startsWith("vp08") ? "vp8" : track.codec, codedWidth: track.video.width, codedHeight: track.video.height, description };
        this.w = track.track_width || track.video.width;
        this.h = track.track_height || track.video.height;
        this.duration = track.duration / track.timescale;
        this.fps = track.nb_samples / Math.max(0.001, this.duration);
        file.setExtractionOptions(track.id, null, { nbSamples: Infinity });
        file.start();
      };
      file.onSamples = (_id: number, _u: unknown, samples: any[]) => {
        for (const s of samples) this.samples.push({ data: s.data, ts: Math.round((s.cts * 1e6) / s.timescale), dur: Math.round((s.duration * 1e6) / s.timescale), key: s.is_sync });
        if (this.samples.length >= track.nb_samples) {
          this.samples.sort((a, b) => a.ts - b.ts); // presentation order, for lookup
          resolve();
        }
      };
      (buf as any).fileStart = 0;
      file.appendBuffer(buf);
      file.flush();
    });
  }

  private ensureDecoder() {
    if (this.decoder && this.decoder.state === "configured") return;
    this.decoder = new VideoDecoder({
      output: (f) => {
        this.out.set(f.timestamp, f);
        this.waiters = this.waiters.filter((w) => { if (f.timestamp >= w.ts) { w.res(); return false; } return true; });
        // keep memory bounded: drop frames well behind the newest request
        if (this.out.size > 12) { const old = [...this.out.keys()].sort((a, b) => a - b)[0]; this.out.get(old)!.close(); this.out.delete(old); }
      },
      error: () => { this.needKey = true; },
    });
    this.decoder.configure(this.config);
    this.needKey = true;
  }

  /** index of the sample shown at `time` seconds */
  indexAt(time: number) {
    const t = Math.min(time * 1e6, this.samples[this.samples.length - 1].ts);
    let lo = 0, hi = this.samples.length - 1;
    while (lo < hi) { const m = (lo + hi + 1) >> 1; if (this.samples[m].ts <= t) lo = m; else hi = m - 1; }
    return lo;
  }

  /** a copy of the frame at `time` (seconds). The caller closes it. */
  frameAt(time: number): Promise<VideoFrame> {
    const run = this.chain.then(() => this.get(time));
    this.chain = run.catch(() => {});
    return run;
  }

  private async get(time: number): Promise<VideoFrame> {
    if (!this.samples.length) throw new Error("empty video");
    const idx = this.indexAt(time);
    const ts = this.samples[idx].ts;
    const have = this.out.get(ts);
    if (have) return have.clone();
    // decode order is by sample order in the file, which for these sources is close to presentation order;
    // restart from the keyframe before the target when we are not already on the way there
    let key = idx;
    while (key > 0 && !this.samples[key].key) key--;
    this.ensureDecoder();
    if (this.needKey || this.pos < key || this.pos > idx + 1) {
      for (const f of this.out.values()) f.close();
      this.out.clear();
      this.decoder!.reset();
      this.decoder!.configure(this.config);
      this.pos = key;
      this.needKey = false;
    }
    const got = new Promise<void>((res) => this.waiters.push({ ts, res }));
    // a few samples past the target, so decoders with reordering delay release it
    const until = Math.min(this.samples.length, idx + 4);
    while (this.pos < until) {
      const s = this.samples[this.pos++];
      this.decoder!.decode(new EncodedVideoChunk({ type: s.key ? "key" : "delta", timestamp: s.ts, duration: s.dur, data: s.data }));
    }
    const timeout = new Promise<"t">((r) => setTimeout(() => r("t"), 400));
    if ((await Promise.race([got, timeout])) === "t") {
      await this.decoder!.flush();
      this.needKey = true; // after a flush the decoder wants a keyframe
    }
    // the exact frame, or the nearest earlier one we have
    let best: VideoFrame | undefined;
    for (const [k, f] of this.out) if (k <= ts && (!best || k > best.timestamp)) best = f;
    if (!best) best = [...this.out.values()][0];
    if (!best) throw new Error("could not decode frame");
    return best.clone();
  }

  close() {
    for (const f of this.out.values()) f.close();
    this.out.clear();
    try { this.decoder?.close(); } catch {}
  }
}

/** quick probe for import: size, duration, fps, or null when it is not a video we can read */
export async function probeVideo(buf: ArrayBuffer) {
  try {
    const v = await VideoSource.open(buf);
    const ok = await VideoDecoder.isConfigSupported((v as any).config).then((r) => r.supported).catch(() => false);
    v.close();
    return ok ? { w: v.w, h: v.h, duration: v.duration, fps: v.fps } : null;
  } catch { return null; }
}
