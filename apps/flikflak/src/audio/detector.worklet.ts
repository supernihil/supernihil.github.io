// AudioWorklet: runs the detector on the microphone in the audio thread. Also records calibration takes.
import { Detector, HOP, type DetectorOptions, type Fingerprint } from "./detector-core";

declare const registerProcessor: (name: string, ctor: any) => void;
declare class AudioWorkletProcessor { port: MessagePort; constructor(); }
declare const sampleRate: number;

class StapDetector extends AudioWorkletProcessor {
  private det: Detector | null = null;
  private hop = new Float32Array(HOP);
  private n = 0;
  private armed = false;
  private rec: Float32Array | null = null;
  private recN = 0;
  private lastMeter = 0;
  private frames = 0;
  constructor() {
    super();
    this.port.onmessage = (e: MessageEvent) => {
      const m = e.data;
      if (m.fp) this.det = new Detector(m.fp as Fingerprint, m.opts as DetectorOptions);
      if (m.opts && this.det) this.det.opts = m.opts;
      if (m.armed !== undefined) this.armed = m.armed;
      if (m.hold && this.det) this.det.hold(m.hold);
      if (m.record) { this.rec = new Float32Array(Math.round(m.record * sampleRate)); this.recN = 0; }
    };
  }
  process(inputs: Float32Array[][]) {
    const ch = inputs[0]?.[0];
    if (!ch) return true;
    if (this.rec) {
      const take = Math.min(ch.length, this.rec.length - this.recN);
      this.rec.set(ch.subarray(0, take), this.recN);
      this.recN += take;
      if (this.recN >= this.rec.length) { const r = this.rec; this.rec = null; this.port.postMessage({ take: r, sr: sampleRate }, [r.buffer]); }
    }
    for (let i = 0; i < ch.length; i++) {
      this.hop[this.n++] = ch[i];
      if (this.n < HOP) continue;
      this.n = 0;
      this.frames++;
      if (!this.det) {
        // no fingerprint yet: still show a level meter
        let s = 0; for (const v of this.hop) s += v * v;
        if (this.frames - this.lastMeter >= 8) { this.lastMeter = this.frames; this.port.postMessage({ level: Math.sqrt(s / HOP), score: 0 }); }
        continue;
      }
      const r = this.det.push(this.hop);
      if (r.fire && this.armed) this.port.postMessage({ fire: true, score: r.score });
      if (this.frames - this.lastMeter >= 8) { this.lastMeter = this.frames; this.port.postMessage({ level: r.level, score: r.score }); }
    }
    return true;
  }
}
registerProcessor("flikflak-detector", StapDetector);
