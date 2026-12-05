// The sound shutter's brain, as plain code with no Web Audio in it, so it runs the same in the AudioWorklet and
// in unit tests. Two modes:
//   shape — a clap, click or knock: spectral-flux onset gate → 24-band spectrum cosine match against the
//           calibrated fingerprint → 2 of 3 consecutive hops must agree → fire, then a refractory pause
//   tone  — a whistle or a note: YIN pitch within ±30 cents of the calibrated pitch, 2 of 3 hops
export const N = 1024; // analysis window
export const HOP = 256;
export const BANDS = 24;

export class FFT {
  private rev: Uint32Array;
  private cos: Float32Array;
  private sin: Float32Array;
  constructor(public n: number) {
    this.rev = new Uint32Array(n);
    const bits = Math.log2(n);
    for (let i = 0; i < n; i++) { let r = 0; for (let b = 0; b < bits; b++) r |= ((i >> b) & 1) << (bits - 1 - b); this.rev[i] = r; }
    this.cos = new Float32Array(n / 2);
    this.sin = new Float32Array(n / 2);
    for (let i = 0; i < n / 2; i++) { this.cos[i] = Math.cos((-2 * Math.PI * i) / n); this.sin[i] = Math.sin((-2 * Math.PI * i) / n); }
  }
  /** in-place complex FFT */
  run(re: Float32Array, im: Float32Array) {
    const n = this.n;
    for (let i = 0; i < n; i++) { const j = this.rev[i]; if (j > i) { let t = re[i]; re[i] = re[j]; re[j] = t; t = im[i]; im[i] = im[j]; im[j] = t; } }
    for (let size = 2; size <= n; size <<= 1) {
      const half = size >> 1, step = n / size;
      for (let i = 0; i < n; i += size) for (let j = 0; j < half; j++) {
        const k = j * step, a = i + j, b = a + half;
        const tr = re[b] * this.cos[k] - im[b] * this.sin[k], ti = re[b] * this.sin[k] + im[b] * this.cos[k];
        re[b] = re[a] - tr; im[b] = im[a] - ti; re[a] += tr; im[a] += ti;
      }
    }
  }
}

const hann = new Float32Array(N).map((_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (N - 1)));

/** band edges in FFT bins, log-spaced from 100 Hz to 12 kHz (or Nyquist) */
export function bandEdges(sr: number): number[] {
  const lo = 100, hi = Math.min(12000, sr / 2 - 1);
  const edges: number[] = [];
  for (let i = 0; i <= BANDS; i++) edges.push(Math.max(1, Math.round((lo * Math.pow(hi / lo, i / BANDS) * N) / sr)));
  for (let i = 1; i < edges.length; i++) if (edges[i] <= edges[i - 1]) edges[i] = edges[i - 1] + 1;
  return edges;
}

export class Analyzer {
  private fft = new FFT(N);
  private re = new Float32Array(N);
  private im = new Float32Array(N);
  mag = new Float32Array(N / 2 + 1);
  private prev = new Float32Array(N / 2 + 1);
  edges: number[];
  constructor(public sr: number) { this.edges = bandEdges(sr); }
  /** analyse one window: returns log band energies, spectral flux and RMS */
  frame(x: Float32Array) {
    let rms = 0;
    for (let i = 0; i < N; i++) { this.re[i] = x[i] * hann[i]; this.im[i] = 0; rms += x[i] * x[i]; }
    this.fft.run(this.re, this.im);
    let flux = 0;
    for (let k = 0; k <= N / 2; k++) {
      const m = Math.hypot(this.re[k], this.im[k]);
      this.mag[k] = m;
      const d = m - this.prev[k];
      if (d > 0) flux += d;
      this.prev[k] = m;
    }
    const bands = new Float32Array(BANDS);
    for (let b = 0; b < BANDS; b++) {
      let e = 0;
      for (let k = this.edges[b]; k < this.edges[b + 1]; k++) e += this.mag[k] * this.mag[k];
      bands[b] = Math.log(1e-10 + e / (this.edges[b + 1] - this.edges[b]));
    }
    return { bands, flux: flux / (N / 2), rms: Math.sqrt(rms / N) };
  }
}

/** zero-mean, unit-length shape of a band spectrum (so loudness does not matter, only colour) */
export function shape(bands: ArrayLike<number>): Float32Array {
  const v = Float32Array.from(bands);
  let m = 0;
  for (const x of v) m += x;
  m /= v.length;
  let n = 0;
  for (let i = 0; i < v.length; i++) { v[i] -= m; n += v[i] * v[i]; }
  n = Math.sqrt(n) || 1;
  for (let i = 0; i < v.length; i++) v[i] /= n;
  return v;
}

/** cosine similarity, bands weighted by how consistent they were during calibration */
export function weightedCosine(a: ArrayLike<number>, b: ArrayLike<number>, variance?: ArrayLike<number>) {
  let ab = 0, aa = 0, bb = 0;
  for (let i = 0; i < a.length; i++) {
    const w = variance ? 1 / (1 + 8 * variance[i]) : 1;
    ab += w * a[i] * b[i]; aa += w * a[i] * a[i]; bb += w * b[i] * b[i];
  }
  return ab / (Math.sqrt(aa * bb) || 1);
}

/** YIN pitch estimate in Hz, or 0 when there is no clear pitch */
export function yin(x: Float32Array, sr: number, threshold = 0.15): number {
  const W = x.length >> 1;
  const d = new Float32Array(W);
  for (let tau = 1; tau < W; tau++) {
    let s = 0;
    for (let i = 0; i < W; i++) { const v = x[i] - x[i + tau]; s += v * v; }
    d[tau] = s;
  }
  // cumulative mean normalised difference
  let run = 0;
  d[0] = 1;
  for (let tau = 1; tau < W; tau++) { run += d[tau]; d[tau] = run ? (d[tau] * tau) / run : 1; }
  const minTau = Math.floor(sr / 4000), maxTau = Math.min(W - 1, Math.floor(sr / 70));
  for (let tau = Math.max(2, minTau); tau < maxTau; tau++) {
    if (d[tau] < threshold) {
      while (tau + 1 < maxTau && d[tau + 1] < d[tau]) tau++;
      // parabolic interpolation around the minimum
      const a = d[tau - 1], b = d[tau], c = d[tau + 1];
      const shift = (a - c) / (2 * (a - 2 * b + c) || 1);
      return sr / (tau + (Number.isFinite(shift) ? shift : 0));
    }
  }
  return 0;
}
export const cents = (f: number, ref: number) => 1200 * Math.log2(f / ref);

export interface Fingerprint {
  mode: "shape" | "tone";
  bands: number[]; // shape of the sound (zero-mean, unit length)
  variance: number[]; // per band, across the calibration windows
  pitch: number; // Hz, tone mode
  level: number; // RMS of the loudest 300 ms, for the level gate
  sr: number;
}

/**
 * Calibration: for each take (1.5 s), find the loudest 300 ms, take the band shape of every window in it,
 * then average across the takes. Tone mode also takes the median pitch.
 */
export function calibrate(takes: Float32Array[], sr: number, mode: "shape" | "tone"): Fingerprint {
  const shapes: Float32Array[] = [];
  const pitches: number[] = [];
  let level = 0;
  for (const x of takes) {
    const win = Math.round(0.3 * sr);
    // loudest 300 ms by running energy
    let best = 0, bestE = -1, e = 0;
    for (let i = 0; i < x.length; i++) {
      e += x[i] * x[i];
      if (i >= win) e -= x[i - win] * x[i - win];
      if (i >= win - 1 && e > bestE) { bestE = e; best = i - win + 1; }
    }
    level += Math.sqrt(Math.max(0, bestE) / win);
    const a = new Analyzer(sr);
    const seg = x.subarray(best, Math.min(x.length, best + win));
    // only windows that carry most of the energy: the tail of a clap is room noise
    const frames: { bands: Float32Array; rms: number; at: number }[] = [];
    for (let i = 0; i + N <= seg.length; i += HOP) { const f = a.frame(seg.subarray(i, i + N)); frames.push({ bands: f.bands, rms: f.rms, at: i }); }
    const peak = Math.max(...frames.map((f) => f.rms), 0);
    for (const f of frames) {
      if (f.rms < peak * 0.25) continue;
      shapes.push(shape(f.bands));
      if (mode === "tone") { const p = yin(seg.subarray(f.at, f.at + N), sr); if (p) pitches.push(p); }
    }
  }
  if (!shapes.length) throw new Error("no sound in the calibration takes");
  const mean = new Array(BANDS).fill(0), variance = new Array(BANDS).fill(0);
  for (const s of shapes) for (let b = 0; b < BANDS; b++) mean[b] += s[b] / shapes.length;
  for (const s of shapes) for (let b = 0; b < BANDS; b++) variance[b] += (s[b] - mean[b]) ** 2 / shapes.length;
  pitches.sort((a, b) => a - b);
  return { mode, bands: Array.from(shape(mean)), variance, pitch: pitches[pitches.length >> 1] || 0, level: level / takes.length, sr };
}

export interface DetectorOptions { threshold: number; refractoryMs: number; centsTolerance: number }
export const DEFAULT_DETECTOR: DetectorOptions = { threshold: 0.82, refractoryMs: 750, centsTolerance: 30 };

/** streaming detector: feed hops of HOP samples, get a score and a fire flag back */
export class Detector {
  private a: Analyzer;
  private buf = new Float32Array(N);
  private filled = 0;
  private fluxMean = 0;
  private fluxVar = 0;
  private noise = 0.002;
  private votes: boolean[] = [];
  private window = 0; // hops left in the current 3-hop confirmation window
  private quietUntil = 0;
  private t = 0; // samples seen
  constructor(public fp: Fingerprint, public opts: DetectorOptions = DEFAULT_DETECTOR) { this.a = new Analyzer(fp.sr); }

  /** push one hop (HOP samples). Returns the match score (0..1) and whether to fire. */
  push(hop: Float32Array): { score: number; fire: boolean; level: number } {
    this.buf.copyWithin(0, HOP);
    this.buf.set(hop, N - HOP);
    this.filled = Math.min(N, this.filled + HOP);
    this.t += HOP;
    if (this.filled < N) return { score: 0, fire: false, level: 0 };
    const f = this.a.frame(this.buf);
    const now = (this.t / this.fp.sr) * 1000;
    // adaptive flux statistics and noise floor, updated only while nothing is happening
    const z = (f.flux - this.fluxMean) / Math.sqrt(this.fluxVar + 1e-12);
    const loudEnough = f.rms > Math.max(this.noise * 4, this.fp.level * 0.15);
    let score = 0;
    if (this.fp.mode === "tone") {
      const p = loudEnough ? yin(this.buf, this.fp.sr) : 0;
      score = p && this.fp.pitch ? Math.max(0, 1 - Math.abs(cents(p, this.fp.pitch)) / (this.opts.centsTolerance * 2)) : 0;
      const ok = p > 0 && Math.abs(cents(p, this.fp.pitch)) <= this.opts.centsTolerance;
      if (!loudEnough) this.learn(f.flux, f.rms);
      return this.vote(ok, score, now, f.rms, loudEnough);
    }
    const onset = loudEnough && z > 3;
    score = loudEnough ? Math.max(0, weightedCosine(shape(f.bands), this.fp.bands, this.fp.variance)) : 0;
    if (!onset && this.window === 0) this.learn(f.flux, f.rms);
    if (onset && this.window === 0 && now >= this.quietUntil) { this.window = 3; this.votes = []; }
    return this.vote(score >= this.opts.threshold, score, now, f.rms, this.window > 0);
  }

  private vote(ok: boolean, score: number, now: number, level: number, counting: boolean) {
    if (now < this.quietUntil) return { score, fire: false, level };
    if (this.fp.mode === "tone") {
      // a sliding 3-hop window for tones: they have no sharp onset
      this.votes.push(ok && counting);
      if (this.votes.length > 3) this.votes.shift();
      if (this.votes.filter(Boolean).length >= 2) return this.fire(score, now, level);
      return { score, fire: false, level };
    }
    if (this.window > 0) {
      this.votes.push(ok);
      this.window--;
      if (this.votes.filter(Boolean).length >= 2) return this.fire(score, now, level);
      if (this.window === 0) this.votes = [];
    }
    return { score, fire: false, level };
  }
  private fire(score: number, now: number, level: number) {
    this.votes = [];
    this.window = 0;
    this.quietUntil = now + this.opts.refractoryMs;
    return { score, fire: true, level };
  }
  private learn(flux: number, rms: number) {
    const k = 0.05;
    const d = flux - this.fluxMean;
    this.fluxMean += k * d;
    this.fluxVar = (1 - k) * (this.fluxVar + k * d * d);
    this.noise = this.noise * 0.98 + rms * 0.02;
  }
  /** mute: ignore the next ms (the app's own shutter sound must not trigger it) */
  hold(ms: number) { this.quietUntil = Math.max(this.quietUntil, (this.t / this.fp.sr) * 1000 + ms); }
}
