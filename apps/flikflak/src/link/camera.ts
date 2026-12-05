// A phone that is a camera for someone else's film. It joins with the three words (or the QR code), then does
// what the director says: take frame X at time T (by its own clock), send the picture, forget it once the director
// has it. It stores nothing but the last few pictures in memory, for its onion skin, and the address of its film
// so it can come back after a reload without a new code.
import { create } from "zustand";
import type { Peer } from "@sloev/corvax";
import { makePeer, now, Wire } from "./net";
import { LINK, PROTOCOL, type Msg } from "./protocol";
import { pairTopic } from "./words";
import type { Camera } from "../capture/camera";

export interface CamSession { director: string; film: string; angle: string; index: number; at: number }
const KEY = "flikflak.cams";
export function savedSessions(): CamSession[] {
  try { const v = JSON.parse(localStorage.getItem(KEY) || "[]"); return Array.isArray(v) ? v : []; } catch { return []; }
}
function saveSession(s: CamSession | null, drop?: string) {
  const list = savedSessions().filter((x) => x.director !== (s?.director ?? drop));
  if (s) list.unshift(s);
  try { localStorage.setItem(KEY, JSON.stringify(list.slice(0, 6))); } catch {}
}
export const forgetSession = (director: string) => saveSession(null, director);

export interface CamLinkState {
  status: "off" | "finding" | "connecting" | "on" | "lost" | "nocode" | "removed" | "full" | "error";
  film: string;
  index: number;
  onion: number;
  /** pictures taken and not yet confirmed by the director */
  sending: number;
  /** pictures taken in this session */
  taken: number;
  /** the last pictures, newest last (object URLs), for the onion skin */
  recent: string[];
  /** bumps on every shot, for the flash */
  shot: number;
}
export const useCamLink = create<CamLinkState>(() => ({ status: "off", film: "", index: 0, onion: 2, sending: 0, taken: 0, recent: [], shot: 0 }));
const put = (p: Partial<CamLinkState>) => useCamLink.setState(p);

async function jpeg(src: CanvasImageSource, w: number, h: number, quality: number): Promise<Uint8Array> {
  let blob: Blob;
  if (typeof OffscreenCanvas !== "undefined") {
    const c = new OffscreenCanvas(w, h);
    c.getContext("2d")!.drawImage(src, 0, 0, w, h);
    blob = await c.convertToBlob({ type: "image/jpeg", quality });
  } else {
    const c = document.createElement("canvas");
    c.width = w; c.height = h;
    c.getContext("2d")!.drawImage(src, 0, 0, w, h);
    blob = await new Promise<Blob>((r, x) => c.toBlob((b) => (b ? r(b) : x(new Error("encode"))), "image/jpeg", quality));
  }
  return new Uint8Array(await blob.arrayBuffer());
}

interface Pending { frame: string; bytes: Uint8Array; w: number; h: number; at: number }

class CamLink {
  private peer: Peer | null = null;
  private wire: Wire | null = null;
  private session: CamSession | null = null;
  private camera: Camera | null = null;
  private unacked = new Map<string, Pending>();
  private peeker: ReturnType<typeof setInterval> | null = null;
  private retry: ReturnType<typeof setTimeout> | null = null;
  private tries = 0;
  private gen = 0;
  name = "";

  attach(camera: Camera | null) { this.camera = camera; }

  /** join a film with its code: find the director on the code's topic, then say hello with the code */
  async join(code: number[]) {
    const gen = ++this.gen;
    this.reset();
    put({ status: "finding" });
    try {
      const peer = await this.ensurePeer();
      const topic = await peer.topic(pairTopic(code));
      let found: { address: string }[] = [];
      for (let i = 0; i < 4 && !found.length; i++) {
        found = (await topic.search()).filter((x) => x.address !== peer.address);
        if (!found.length) await new Promise((r) => setTimeout(r, 1500));
        if (gen !== this.gen) return;
      }
      topic.close().catch(() => {});
      if (!found.length) { put({ status: "nocode" }); return; }
      for (const f of found) {
        if (gen !== this.gen) return;
        if (await this.dial(f.address, code, gen)) return;
      }
      if (useCamLink.getState().status !== "nocode") put({ status: "nocode" });
    } catch (e) {
      console.warn("[flikflak] join failed", e);
      if (gen === this.gen) put({ status: "error" });
    }
  }

  /** come back to a film this phone was already a camera for */
  async resume(s: CamSession) {
    const gen = ++this.gen;
    this.reset();
    this.session = s;
    put({ status: "connecting", film: s.film, index: s.index });
    try {
      await this.ensurePeer();
      if (!(await this.dial(s.director, undefined, gen)) && gen === this.gen && this.session) this.again(gen);
    } catch (e) {
      console.warn("[flikflak] resume failed", e);
      if (gen === this.gen) this.again(gen);
    }
  }

  private async ensurePeer() {
    if (!this.peer) this.peer = await makePeer("camera");
    return this.peer;
  }

  /** connect and say hello; true once welcomed */
  private async dial(address: string, code: number[] | undefined, gen: number): Promise<boolean> {
    put({ status: "connecting" });
    let ch;
    try { ch = await this.peer!.connect(address, { timeout: 15000, protocol: LINK }); }
    catch { return false; }
    if (gen !== this.gen) { try { ch.channel.close(); } catch {} return false; }
    const wire = new Wire(ch.channel, address);
    return new Promise<boolean>((done) => {
      const timer = setTimeout(() => { wire.close(); done(false); }, 10000);
      wire.onMsg = (m) => {
        if (m.t === "welcome") {
          clearTimeout(timer);
          this.welcomed(address, wire, m, gen);
          done(true);
        } else if (m.t === "bye") {
          clearTimeout(timer);
          this.bye(m.why, address);
          wire.close();
          done(true);
        }
      };
      wire.onClose = () => { clearTimeout(timer); done(false); };
      const v = this.camera?.size;
      wire.send({ t: "hello", v: PROTOCOL, name: this.name, ...(code ? { code } : {}), ...(v?.w ? { w: v.w, h: v.h } : {}) });
    });
  }

  private welcomed(address: string, wire: Wire, m: Extract<Msg, { t: "welcome" }>, gen: number) {
    this.wire = wire;
    this.tries = 0;
    this.session = { director: address, film: m.film, angle: m.angle, index: m.index, at: Date.now() };
    saveSession(this.session);
    put({ status: "on", film: m.film, index: m.index, onion: m.onion });
    wire.onMsg = (x) => this.message(x);
    wire.onClose = () => { if (this.wire === wire) { this.wire = null; this.stopPeek(); if (gen === this.gen && this.session) { put({ status: "lost" }); this.again(gen); } } };
    // pictures the director never confirmed (the line dropped): send them again
    for (const p of this.unacked.values()) this.send(p);
    this.startPeek();
  }

  private bye(why: "code" | "full" | "removed", address: string) {
    if (why === "removed") { forgetSession(address); this.session = null; }
    put({ status: why === "code" ? "nocode" : why });
  }

  private again(gen: number) {
    if (this.retry) clearTimeout(this.retry);
    const wait = Math.min(15000, 1000 * 2 ** this.tries++);
    this.retry = setTimeout(() => { if (gen === this.gen && this.session && !this.wire) this.resume(this.session); }, wait);
  }

  private message(m: Msg) {
    if (m.t === "ping") this.wire?.send({ t: "pong", a: m.a, b: now() });
    else if (m.t === "shoot") this.shootAt(m.frame, m.at);
    else if (m.t === "got") { this.unacked.delete(m.frame); put({ sending: this.unacked.size }); }
    else if (m.t === "set") { if (m.onion !== undefined) put({ onion: m.onion }); }
    else if (m.t === "bye") { const a = this.session?.director; if (a) this.bye(m.why, a); this.wire?.close(); }
  }

  private shootAt(frame: string, at: number) {
    if (this.unacked.has(frame)) return;
    const wait = Math.max(0, Math.min(2000, at - now()));
    setTimeout(() => this.take(frame), wait);
  }

  private async take(frame: string) {
    const c = this.camera;
    if (!c || !c.size.w) return;
    const { w, h } = c.size;
    const at = Date.now();
    put({ shot: useCamLink.getState().shot + 1 });
    try {
      const bytes = await jpeg(c.video, w, h, 0.9);
      const p: Pending = { frame, bytes, w, h, at };
      this.unacked.set(frame, p);
      const s = useCamLink.getState();
      const recent = [...s.recent, URL.createObjectURL(new Blob([bytes as BlobPart], { type: "image/jpeg" }))];
      while (recent.length > 4) URL.revokeObjectURL(recent.shift()!);
      put({ recent, taken: s.taken + 1, sending: this.unacked.size });
      this.send(p);
    } catch (e) { console.warn("[flikflak] picture failed", e); }
  }

  private send(p: Pending) {
    this.wire?.sendBytes((id, n) => ({ t: "put", id, frame: p.frame, w: p.w, h: p.h, at: p.at, size: p.bytes.length, n }), p.bytes);
  }

  /** a small live picture now and then, so the director sees what this camera sees */
  private startPeek() {
    this.stopPeek();
    let busy = false;
    this.peeker = setInterval(async () => {
      const c = this.camera, wire = this.wire;
      if (busy || !c || !wire?.open || !c.size.w || this.unacked.size) return;
      busy = true;
      try {
        const k = 240 / Math.max(c.size.w, c.size.h);
        const bytes = await jpeg(c.video, Math.round(c.size.w * k), Math.round(c.size.h * k), 0.6);
        await wire.sendBytes((id, n) => ({ t: "peek", id, n, size: bytes.length }), bytes);
      } catch {} finally { busy = false; }
    }, 1200);
  }
  private stopPeek() { if (this.peeker) clearInterval(this.peeker); this.peeker = null; }

  /** the person at this camera pressed the shutter: ask the director to fire every camera */
  wantShoot() { return !!this.wire?.send({ t: "want-shoot" }); }

  get online() { return !!this.wire?.open; }

  private reset() {
    if (this.retry) clearTimeout(this.retry);
    this.retry = null;
    this.stopPeek();
    const w = this.wire;
    this.wire = null;
    w?.close();
    this.session = null;
    this.unacked.clear();
    const s = useCamLink.getState();
    for (const u of s.recent) URL.revokeObjectURL(u);
    put({ status: "off", sending: 0, taken: 0, recent: [], film: "", index: 0 });
  }

  /** leave the film (it can be joined again with a new code) */
  leave() {
    const a = this.session?.director;
    this.gen++;
    this.reset();
    if (a) forgetSession(a);
  }
  /** stop for now; the film is still remembered */
  stop() { this.gen++; this.reset(); this.peer?.close().catch(() => {}); this.peer = null; }
}

export const camLink = new CamLink();
