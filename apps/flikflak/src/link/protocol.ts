// What the director and its cameras say to each other over a CORVAX DataChannel. Control messages are JSON text;
// pictures go as binary chunks of at most 15 KB (a relayed channel's frames are small), each with an 8-byte header:
// transfer id and chunk number. Everything here is pure, so it is unit-tested without a network.

export const PROTOCOL = 1;
/** the CORVAX app protocol of a FlikFlak link: the director accepts only these connections */
export const LINK = "flikflak/1";
export const CHUNK = 15000;

export type Msg =
  // camera → director: who I am. A new camera brings the pairing code; a known one does not need it
  | { t: "hello"; v: number; name: string; code?: number[]; w?: number; h?: number }
  // director → camera: you are this angle of this film
  | { t: "welcome"; angle: string; index: number; film: string; width: number; height: number; onion: number }
  | { t: "bye"; why: "code" | "full" | "removed" }
  // clock: the director asks for the camera's time, the camera answers with it
  | { t: "ping"; a: number }
  | { t: "pong"; a: number; b: number }
  // director → camera: take frame `frame` at the camera's own clock time `at`
  | { t: "shoot"; frame: string; at: number }
  // camera → director: here comes the picture of `frame` as transfer `id` in `n` chunks
  | { t: "put"; id: number; frame: string; w: number; h: number; at: number; size: number; n: number }
  // director → camera: the picture arrived and is stored; the camera can forget it
  | { t: "got"; frame: string }
  // camera → director: please fire all cameras (the camera operator pressed the shutter)
  | { t: "want-shoot" }
  // camera → director: a small live picture for the director's angle views (JPEG in the next binary message)
  | { t: "peek"; id: number; n: number; size: number }
  // director → camera: settings the director changed for this camera
  | { t: "set"; onion?: number; torch?: boolean; lock?: boolean }
  // camera → director: what it is doing
  | { t: "state"; battery?: number; ready: boolean; w: number; h: number };

export function chunk(id: number, seq: number, bytes: Uint8Array): Uint8Array {
  const out = new Uint8Array(8 + bytes.length);
  const v = new DataView(out.buffer);
  v.setUint32(0, id);
  v.setUint32(4, seq);
  out.set(bytes, 8);
  return out;
}
export function unchunk(buf: ArrayBuffer): { id: number; seq: number; bytes: Uint8Array } {
  const v = new DataView(buf);
  return { id: v.getUint32(0), seq: v.getUint32(4), bytes: new Uint8Array(buf, 8) };
}
export function split(bytes: Uint8Array, size = CHUNK): Uint8Array[] {
  const out: Uint8Array[] = [];
  for (let i = 0; i < bytes.length; i += size) out.push(bytes.subarray(i, i + size));
  if (!out.length) out.push(new Uint8Array(0));
  return out;
}

/** puts chunks back together. A transfer is announced first (its `n` and `size`), then its chunks arrive in any order */
export class Assembler<M> {
  private open = new Map<number, { meta: M; n: number; size: number; parts: (Uint8Array | undefined)[]; got: number; at: number }>();
  constructor(private maxOpen = 16) {}
  expect(id: number, n: number, size: number, meta: M, now = Date.now()) {
    if (n < 1 || n > 4096 || size < 0 || size > 64e6) throw new Error("bad transfer");
    // a camera that reconnected may start over: drop the oldest
    while (this.open.size >= this.maxOpen) this.open.delete(this.open.keys().next().value!);
    this.open.set(id, { meta, n, size, parts: new Array(n), got: 0, at: now });
  }
  /** add a chunk; returns the whole picture with its meta once the last chunk is in */
  add(buf: ArrayBuffer): { meta: M; bytes: Uint8Array } | null {
    if (buf.byteLength < 8) return null;
    const c = unchunk(buf);
    const t = this.open.get(c.id);
    if (!t || c.seq >= t.n || t.parts[c.seq]) return null;
    t.parts[c.seq] = c.bytes.slice();
    t.got++;
    if (t.got < t.n) return null;
    this.open.delete(c.id);
    const out = new Uint8Array(t.size);
    let o = 0;
    for (const p of t.parts) { if (o + p!.length > t.size) return null; out.set(p!, o); o += p!.length; }
    return o === t.size ? { meta: t.meta, bytes: out } : null;
  }
  get pending() { return this.open.size; }
}

/**
 * Clock offset from ping/pong samples: the camera's clock minus the director's. A sample is (a, b, c): the director
 * sent at a, the camera read its clock b, the answer arrived at c. The quickest round trip gives the best estimate.
 */
export function clockOffset(samples: { a: number; b: number; c: number }[]): { offset: number; rtt: number } | null {
  let best: { offset: number; rtt: number } | null = null;
  for (const s of samples) {
    const rtt = s.c - s.a;
    if (rtt < 0) continue;
    if (!best || rtt < best.rtt) best = { offset: s.b - (s.a + s.c) / 2, rtt };
  }
  return best;
}

/** how far ahead to schedule a shot so every camera hears about it in time: the slowest one-way trip, plus margin */
export function leadTime(rtts: number[]): number {
  if (!rtts.length) return 0;
  return Math.min(600, Math.max(...rtts) / 2 + 80);
}

export function parse(text: string): Msg | null {
  try {
    const m = JSON.parse(text);
    return m && typeof m.t === "string" ? (m as Msg) : null;
  } catch { return null; }
}
