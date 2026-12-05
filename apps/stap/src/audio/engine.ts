// Sound: effects, the built-in sound library, playback in sync with the film, and the offline mixdown.
// Preview and export schedule sounds with the same function (schedule), on a live AudioContext or an
// OfflineAudioContext, so what you hear while editing is what the video gets.
import type { AudioEvent } from "../model/resolve";
import type { AudioFx } from "../model/types";
import { readFile } from "../storage/opfs-core";

let ctx: AudioContext | null = null;
/** the shared context. Create/resume it from a tap (browsers require a user gesture). */
export function audioCtx(): AudioContext {
  if (!ctx) ctx = new AudioContext({ latencyHint: "interactive" });
  if (ctx.state === "suspended") ctx.resume().catch(() => {});
  return ctx;
}

const buffers = new Map<string, Promise<AudioBuffer>>();
/** decoded audio for a stored file (cached) */
export function bufferOf(file: string): Promise<AudioBuffer> {
  let b = buffers.get(file);
  if (!b) {
    b = readFile(file).then(async (f) => {
      if (!f) throw new Error(`missing ${file}`);
      // decode with a throwaway offline context: works before any user gesture
      return new OfflineAudioContext(1, 1, 48000).decodeAudioData(await f.arrayBuffer());
    });
    buffers.set(file, b);
    b.catch(() => buffers.delete(file));
  }
  return b;
}

/** an effect chain: connect a source to `input`, take sound from `output`. `rate` multiplies playback speed. */
export function buildFx(c: BaseAudioContext, fx: AudioFx | string, when: number): { input: AudioNode; output: AudioNode; rate: number; stop: (t: number) => void } {
  const stops: AudioScheduledSourceNode[] = [];
  const stop = (t: number) => stops.forEach((s) => { try { s.stop(t); } catch {} });
  if (fx === "robot") {
    // ring modulation at a low buzz, plus a little hard clipping
    const ring = c.createGain();
    ring.gain.value = 0;
    const osc = c.createOscillator();
    osc.type = "square";
    osc.frequency.value = 55;
    const depth = c.createGain();
    depth.gain.value = 1;
    osc.connect(depth).connect(ring.gain);
    osc.start(when);
    stops.push(osc);
    const shaper = c.createWaveShaper();
    const curve = new Float32Array(1024);
    for (let i = 0; i < curve.length; i++) { const x = (i / 511.5) - 1; curve[i] = Math.max(-0.6, Math.min(0.6, x * 1.8)); }
    shaper.curve = curve;
    const bp = c.createBiquadFilter();
    bp.type = "bandpass";
    bp.frequency.value = 1400;
    bp.Q.value = 0.7;
    const out = c.createGain();
    out.gain.value = 1.6;
    ring.connect(shaper).connect(bp).connect(out);
    return { input: ring, output: out, rate: 1, stop };
  }
  if (fx === "alien") {
    // higher and wobbly: faster playback, vibrato on the pitch, thin and ringing
    const input = c.createGain();
    const hp = c.createBiquadFilter();
    hp.type = "highpass";
    hp.frequency.value = 500;
    const peak = c.createBiquadFilter();
    peak.type = "peaking";
    peak.frequency.value = 2600;
    peak.Q.value = 6;
    peak.gain.value = 9;
    const trem = c.createGain();
    trem.gain.value = 0.75;
    const lfo = c.createOscillator();
    lfo.frequency.value = 9;
    const lfoGain = c.createGain();
    lfoGain.gain.value = 0.25;
    lfo.connect(lfoGain).connect(trem.gain);
    lfo.start(when);
    stops.push(lfo);
    input.connect(hp).connect(peak).connect(trem);
    return { input, output: trem, rate: 1.45, stop };
  }
  if (fx === "echo") {
    const input = c.createGain();
    const out = c.createGain();
    const delay = c.createDelay(2);
    delay.delayTime.value = 0.28;
    const fb = c.createGain();
    fb.gain.value = 0.45;
    const wet = c.createGain();
    wet.gain.value = 0.6;
    input.connect(out);
    input.connect(delay);
    delay.connect(fb).connect(delay);
    delay.connect(wet).connect(out);
    return { input, output: out, rate: 1, stop };
  }
  const g = c.createGain();
  return { input: g, output: g, rate: 1, stop };
}

/** extra time an effect rings after its sound ends */
export const fxTail = (fx: string) => (fx === "echo" ? 2 : 0);

/**
 * Schedule sounds on a context. `filmTime` is where in the film playback starts; `at` is the context time that
 * corresponds to it. Returns a stop function.
 */
export function schedule(c: BaseAudioContext, events: AudioEvent[], bufs: Map<string, AudioBuffer>, at: number, filmTime: number, dest: AudioNode = c.destination) {
  const stops: (() => void)[] = [];
  for (const e of events) {
    const buf = bufs.get(e.file);
    if (!buf) continue;
    const endFilm = e.when + e.duration;
    if (endFilm <= filmTime) continue;
    const skip = Math.max(0, filmTime - e.when); // starting mid-sound
    const start = at + Math.max(0, e.when - filmTime);
    const src = c.createBufferSource();
    src.buffer = buf;
    const fx = buildFx(c, e.fx, start);
    const rate = e.speed * fx.rate;
    src.playbackRate.value = rate;
    const g = c.createGain();
    const vol = e.volume;
    const len = e.duration - skip;
    // fades, as gain ramps (a fade that started before `filmTime` resumes at the right level)
    const level = (x: number) => {
      let v = vol;
      if (e.fadeIn > 0 && x < e.fadeIn) v *= x / e.fadeIn;
      if (e.fadeOut > 0 && x > e.duration - e.fadeOut) v *= Math.max(0, (e.duration - x) / e.fadeOut);
      return v;
    };
    g.gain.setValueAtTime(level(skip), start);
    if (e.fadeIn > skip) g.gain.linearRampToValueAtTime(vol, start + (e.fadeIn - skip));
    if (e.fadeOut > 0) {
      const fs = Math.max(skip, e.duration - e.fadeOut);
      g.gain.setValueAtTime(level(fs), start + (fs - skip));
      g.gain.linearRampToValueAtTime(0, start + len);
    }
    src.connect(fx.input);
    fx.output.connect(g).connect(dest);
    src.start(start, e.offset + skip * e.speed, len * rate);
    src.stop(start + len + 0.01);
    fx.stop(start + len + fxTail(e.fx));
    stops.push(() => { try { src.stop(); } catch {} fx.stop(0); g.disconnect(); });
  }
  return () => stops.forEach((s) => s());
}

export async function loadBuffers(events: AudioEvent[]) {
  const m = new Map<string, AudioBuffer>();
  await Promise.all([...new Set(events.map((e) => e.file))].map(async (f) => { try { m.set(f, await bufferOf(f)); } catch {} }));
  return m;
}

/** render the whole soundtrack, `seconds` long, at 48 kHz stereo */
export async function mixdown(events: AudioEvent[], seconds: number, rate = 48000): Promise<AudioBuffer> {
  const c = new OfflineAudioContext(2, Math.max(1, Math.ceil(seconds * rate)), rate);
  const bufs = await loadBuffers(events);
  // a little headroom, then a limiter so stacked sounds do not clip
  const comp = c.createDynamicsCompressor();
  comp.threshold.value = -3;
  comp.knee.value = 0;
  comp.ratio.value = 20;
  comp.attack.value = 0.002;
  comp.release.value = 0.1;
  comp.connect(c.destination);
  schedule(c, events, bufs, 0, 0, comp);
  return c.startRendering();
}

/** 16-bit PCM WAV */
export function wav(buf: AudioBuffer): Blob {
  const ch = buf.numberOfChannels, n = buf.length, rate = buf.sampleRate;
  const out = new DataView(new ArrayBuffer(44 + n * ch * 2));
  const str = (o: number, s: string) => { for (let i = 0; i < s.length; i++) out.setUint8(o + i, s.charCodeAt(i)); };
  str(0, "RIFF"); out.setUint32(4, 36 + n * ch * 2, true); str(8, "WAVE"); str(12, "fmt ");
  out.setUint32(16, 16, true); out.setUint16(20, 1, true); out.setUint16(22, ch, true); out.setUint32(24, rate, true);
  out.setUint32(28, rate * ch * 2, true); out.setUint16(32, ch * 2, true); out.setUint16(34, 16, true); str(36, "data"); out.setUint32(40, n * ch * 2, true);
  const data = Array.from({ length: ch }, (_, i) => buf.getChannelData(i));
  let o = 44;
  for (let i = 0; i < n; i++) for (let c = 0; c < ch; c++) { const v = Math.max(-1, Math.min(1, data[c][i])); out.setInt16(o, v < 0 ? v * 0x8000 : v * 0x7fff, true); o += 2; }
  return new Blob([out.buffer], { type: "audio/wav" });
}

/** a live player for the edit view: start at a film time, stop any time */
export class Player {
  private stopFn: (() => void) | null = null;
  async start(events: AudioEvent[], filmTime: number) {
    this.stop();
    const c = audioCtx();
    const bufs = await loadBuffers(events);
    const at = c.currentTime + 0.05;
    this.stopFn = schedule(c, events, bufs, at, filmTime);
    return at;
  }
  stop() { this.stopFn?.(); this.stopFn = null; }
}

/** play one sound right now (sound library preview, recording playback) */
export async function playOnce(file: string, fx: AudioFx = "none") {
  const c = audioCtx();
  const buf = await bufferOf(file);
  const e: AudioEvent = { clipId: "x", file, when: 0, offset: 0, duration: buf.duration, volume: 1, fadeIn: 0, fadeOut: 0, fx, speed: 1 };
  return schedule(c, [e], new Map([[file, buf]]), c.currentTime + 0.02, 0);
}
