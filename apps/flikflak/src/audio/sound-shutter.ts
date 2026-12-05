// Main-thread side of the sound shutter: wires the microphone (from the camera's stream) to the worklet,
// runs calibration, and keeps the fingerprint in IndexedDB.
import workletUrl from "./detector.worklet.ts?worker&url";
import { calibrate, DEFAULT_DETECTOR, type DetectorOptions, type Fingerprint } from "./detector-core";
import { audioCtx } from "./engine";
import { kvGet, kvSet } from "../storage/db";

export type Meter = { level: number; score: number };

export class SoundShutter {
  private node: AudioWorkletNode | null = null;
  private src: MediaStreamAudioSourceNode | null = null;
  private takeWaiter: ((x: { take: Float32Array; sr: number }) => void) | null = null;
  fp: Fingerprint | null = null;
  opts: DetectorOptions = { ...DEFAULT_DETECTOR };
  onFire?: () => void;
  onMeter?: (m: Meter) => void;

  async load() {
    this.fp = (await kvGet<Fingerprint>("soundShutter.fp")) || null;
    this.opts = { ...DEFAULT_DETECTOR, ...((await kvGet<DetectorOptions>("soundShutter.opts")) || {}) };
    return this.fp;
  }

  /** connect to a stream that has an audio track. Call from a tap (the AudioContext must be allowed to start). */
  async connect(stream: MediaStream) {
    const c = audioCtx();
    if (c.state !== "running") await c.resume();
    if (!this.node) {
      await c.audioWorklet.addModule(workletUrl);
      this.node = new AudioWorkletNode(c, "flikflak-detector", { numberOfInputs: 1, numberOfOutputs: 0, channelCount: 1, channelCountMode: "explicit" });
      this.node.port.onmessage = (e) => {
        const m = e.data;
        if (m.fire) this.onFire?.();
        if (m.level !== undefined) this.onMeter?.({ level: m.level, score: m.score });
        if (m.take) { this.takeWaiter?.(m); this.takeWaiter = null; }
      };
    }
    this.src?.disconnect();
    this.src = c.createMediaStreamSource(stream);
    this.src.connect(this.node);
    if (this.fp) this.node.port.postMessage({ fp: this.fp, opts: this.opts });
  }

  arm(on: boolean) { this.node?.port.postMessage({ armed: on }); }
  /** ignore sound for a while (our own shutter click) */
  hold(ms: number) { this.node?.port.postMessage({ hold: ms }); }

  /** record one 1.5 s calibration take */
  record(seconds = 1.5): Promise<{ take: Float32Array; sr: number }> {
    return new Promise((res) => { this.takeWaiter = res; this.node!.port.postMessage({ record: seconds }); });
  }

  async calibrate(takes: Float32Array[], sr: number, mode: "shape" | "tone") {
    const fp = calibrate(takes, sr, mode);
    this.fp = fp;
    await kvSet("soundShutter.fp", fp);
    this.node?.port.postMessage({ fp, opts: this.opts });
    return fp;
  }
  async setOptions(o: Partial<DetectorOptions>) {
    this.opts = { ...this.opts, ...o };
    await kvSet("soundShutter.opts", this.opts);
    this.node?.port.postMessage({ opts: this.opts });
  }
  disconnect() { this.src?.disconnect(); this.src = null; }
}
