// The built-in sound library. Every sound is synthesised (no samples to license or download), rendered with
// an OfflineAudioContext into a WAV the first time it is used in a project.
import { wav } from "./engine";

export interface Sfx { id: string; emoji: string; seconds: number; make: (c: OfflineAudioContext) => void }

function noise(c: BaseAudioContext, seconds: number) {
  const b = c.createBuffer(1, Math.ceil(seconds * c.sampleRate), c.sampleRate);
  const d = b.getChannelData(0);
  let s = 12345;
  for (let i = 0; i < d.length; i++) { s = (s * 1103515245 + 12345) & 0x7fffffff; d[i] = (s / 0x3fffffff) - 1; }
  const n = c.createBufferSource();
  n.buffer = b;
  return n;
}
function env(c: BaseAudioContext, peak: number, a: number, d: number, at = 0) {
  const g = c.createGain();
  g.gain.setValueAtTime(0, at);
  g.gain.linearRampToValueAtTime(peak, at + a);
  g.gain.exponentialRampToValueAtTime(0.0001, at + a + d);
  return g;
}
function tone(c: OfflineAudioContext, type: OscillatorType, f0: number, f1: number, at: number, dur: number, peak = 0.6, out: AudioNode = c.destination) {
  const o = c.createOscillator();
  o.type = type;
  o.frequency.setValueAtTime(f0, at);
  o.frequency.exponentialRampToValueAtTime(f1, at + dur);
  const g = env(c, peak, 0.005, dur, at);
  o.connect(g).connect(out);
  o.start(at);
  o.stop(at + dur + 0.05);
}

export const SFX: Sfx[] = [
  { id: "pop", emoji: "🫧", seconds: 0.25, make: (c) => tone(c, "sine", 900, 220, 0, 0.12, 0.9) },
  { id: "boing", emoji: "🦘", seconds: 0.9, make: (c) => {
    const o = c.createOscillator();
    o.type = "triangle";
    o.frequency.setValueAtTime(140, 0);
    o.frequency.exponentialRampToValueAtTime(520, 0.25);
    const vib = c.createOscillator(); vib.frequency.value = 14;
    const vg = c.createGain(); vg.gain.setValueAtTime(90, 0); vg.gain.linearRampToValueAtTime(0, 0.8);
    vib.connect(vg).connect(o.frequency);
    const g = env(c, 0.7, 0.01, 0.8);
    o.connect(g).connect(c.destination);
    o.start(0); vib.start(0); o.stop(0.9); vib.stop(0.9);
  } },
  { id: "whoosh", emoji: "💨", seconds: 0.8, make: (c) => {
    const n = noise(c, 0.8);
    const f = c.createBiquadFilter(); f.type = "bandpass"; f.Q.value = 2;
    f.frequency.setValueAtTime(300, 0); f.frequency.exponentialRampToValueAtTime(3500, 0.35); f.frequency.exponentialRampToValueAtTime(500, 0.75);
    const g = c.createGain(); g.gain.setValueAtTime(0, 0); g.gain.linearRampToValueAtTime(0.9, 0.3); g.gain.linearRampToValueAtTime(0, 0.78);
    n.connect(f).connect(g).connect(c.destination); n.start(0);
  } },
  { id: "ding", emoji: "🔔", seconds: 1.6, make: (c) => { tone(c, "sine", 1320, 1318, 0, 1.5, 0.5); tone(c, "sine", 2640, 2630, 0, 0.7, 0.18); tone(c, "sine", 3960, 3950, 0, 0.3, 0.08); } },
  { id: "drum", emoji: "🥁", seconds: 0.6, make: (c) => {
    tone(c, "sine", 160, 45, 0, 0.45, 1);
    const n = noise(c, 0.1); const f = c.createBiquadFilter(); f.type = "highpass"; f.frequency.value = 2000;
    n.connect(f).connect(env(c, 0.3, 0.001, 0.08)).connect(c.destination); n.start(0);
  } },
  { id: "zap", emoji: "⚡", seconds: 0.45, make: (c) => tone(c, "sawtooth", 1800, 90, 0, 0.4, 0.35) },
  { id: "laser", emoji: "🔫", seconds: 0.5, make: (c) => { for (let i = 0; i < 3; i++) tone(c, "square", 2200, 300, i * 0.12, 0.12, 0.2); } },
  { id: "splash", emoji: "💦", seconds: 1, make: (c) => {
    const n = noise(c, 1); const f = c.createBiquadFilter(); f.type = "lowpass";
    f.frequency.setValueAtTime(6000, 0); f.frequency.exponentialRampToValueAtTime(400, 0.9);
    n.connect(f).connect(env(c, 0.8, 0.01, 0.9)).connect(c.destination); n.start(0);
    for (let i = 0; i < 6; i++) tone(c, "sine", 600 + i * 230, 1400 + i * 300, 0.05 + i * 0.07, 0.06, 0.15);
  } },
  { id: "tada", emoji: "🎉", seconds: 1.6, make: (c) => {
    [523.25, 659.25, 783.99].forEach((f, i) => tone(c, "triangle", f, f, i * 0.09, 0.25, 0.35));
    [523.25, 659.25, 783.99, 1046.5].forEach((f) => tone(c, "triangle", f, f * 0.999, 0.3, 1.2, 0.22));
  } },
  { id: "honk", emoji: "📯", seconds: 0.6, make: (c) => {
    const g = env(c, 0.4, 0.02, 0.5);
    const f = c.createBiquadFilter(); f.type = "lowpass"; f.frequency.value = 1400;
    g.connect(f).connect(c.destination);
    for (const fr of [233, 236]) { const o = c.createOscillator(); o.type = "sawtooth"; o.frequency.value = fr; o.connect(g); o.start(0); o.stop(0.55); }
  } },
  { id: "step", emoji: "👣", seconds: 0.7, make: (c) => {
    for (const at of [0, 0.35]) {
      const n = noise(c, 0.12); const f = c.createBiquadFilter(); f.type = "lowpass"; f.frequency.value = 700;
      n.connect(f).connect(env(c, 0.9, 0.002, 0.1, at)).connect(c.destination); n.start(at);
    }
  } },
  { id: "bubble", emoji: "🐟", seconds: 0.9, make: (c) => { for (let i = 0; i < 5; i++) tone(c, "sine", 300 + i * 70, 900 + i * 120, i * 0.15, 0.08, 0.4); } },
  { id: "clap", emoji: "👏", seconds: 0.4, make: (c) => {
    for (const at of [0, 0.012, 0.024]) {
      const n = noise(c, 0.2); const f = c.createBiquadFilter(); f.type = "bandpass"; f.frequency.value = 1500; f.Q.value = 0.8;
      n.connect(f).connect(env(c, 0.9, 0.001, at === 0.024 ? 0.18 : 0.02, at)).connect(c.destination); n.start(at);
    }
  } },
  { id: "spring", emoji: "🌀", seconds: 1.1, make: (c) => { for (let i = 0; i < 8; i++) tone(c, "triangle", 300 + i * 120, 700 + i * 160, i * 0.12, 0.11, 0.3); } },
];

export async function renderSfx(s: Sfx): Promise<Blob> {
  const c = new OfflineAudioContext(1, Math.ceil(s.seconds * 48000), 48000);
  s.make(c);
  return wav(await c.startRendering());
}
