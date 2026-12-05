// Generates the synthetic WAV fixtures for the sound-shutter tests: node test/fixtures/make-wavs.mjs
import { writeFileSync } from "node:fs";
const SR = 48000;
let seed = 1;
const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647) * 2 - 1;
function biquadBandpass(x, f, q) {
  const w = (2 * Math.PI * f) / SR, al = Math.sin(w) / (2 * q), a0 = 1 + al;
  const b0 = al / a0, b2 = -al / a0, a1 = (-2 * Math.cos(w)) / a0, a2 = (1 - al) / a0;
  const y = new Float32Array(x.length);
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
  for (let i = 0; i < x.length; i++) { const v = b0 * x[i] + b2 * x2 - a1 * y1 - a2 * y2; x2 = x1; x1 = x[i]; y2 = y1; y1 = v; y[i] = v; }
  return y;
}
const clap = (s) => { seed = s; const n = Math.round(0.12 * SR); const x = new Float32Array(n); for (let i = 0; i < n; i++) x[i] = rnd() * Math.exp(-i / (0.018 * SR)); const y = biquadBandpass(x, 1500 + s * 37, 0.9); return y.map((v) => v * 3); };
const knock = () => { const n = Math.round(0.2 * SR); const x = new Float32Array(n); for (let i = 0; i < n; i++) x[i] = 0.8 * Math.sin((2 * Math.PI * 140 * i) / SR) * Math.exp(-i / (0.04 * SR)); return x; };
const tone = (f, secs) => { const n = Math.round(secs * SR); const x = new Float32Array(n); for (let i = 0; i < n; i++) x[i] = 0.4 * Math.sin((2 * Math.PI * f * i) / SR) * Math.min(1, i / 2000, (n - i) / 2000); return x; };
function track(secs, events) {
  seed = 99;
  const x = new Float32Array(Math.round(secs * SR));
  for (let i = 0; i < x.length; i++) x[i] = rnd() * 0.003; // room noise
  for (const [at, s] of events) { const o = Math.round(at * SR); for (let i = 0; i < s.length && o + i < x.length; i++) x[o + i] += s[i]; }
  return x;
}
function wav(name, x) {
  const b = Buffer.alloc(44 + x.length * 2);
  b.write("RIFF", 0); b.writeUInt32LE(36 + x.length * 2, 4); b.write("WAVEfmt ", 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22);
  b.writeUInt32LE(SR, 24); b.writeUInt32LE(SR * 2, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write("data", 36); b.writeUInt32LE(x.length * 2, 40);
  for (let i = 0; i < x.length; i++) b.writeInt16LE(Math.round(Math.max(-1, Math.min(1, x[i])) * 32767), 44 + i * 2);
  writeFileSync(new URL(name, import.meta.url), b);
}
wav("clap-take1.wav", track(1.5, [[0.5, clap(1)]]));
wav("clap-take2.wav", track(1.5, [[0.7, clap(2)]]));
wav("clap-take3.wav", track(1.5, [[0.4, clap(3)]]));
wav("whistle-880.wav", track(1.5, [[0.3, tone(880, 0.9)]]));
// a session: claps at 1.0, 2.0 and 2.4 s (2.4 is inside the refractory time of nothing: 400 ms after 2.0 → too soon),
// knocks at 3.0 and 3.6 s, another clap at 4.5 s
wav("session-claps-knocks.wav", track(5.2, [[1.0, clap(4)], [2.0, clap(5)], [2.4, clap(6)], [3.0, knock()], [3.6, knock()], [4.5, clap(7)]]));
// tones: the calibrated 880 Hz at 0.5 s, 1000 Hz (+220 cents) at 2 s, 890 Hz (+20 cents) at 3.5 s
wav("session-tones.wav", track(5, [[0.5, tone(880, 0.5)], [2.0, tone(1000, 0.5)], [3.5, tone(890, 0.5)]]));
console.log("fixtures written");
