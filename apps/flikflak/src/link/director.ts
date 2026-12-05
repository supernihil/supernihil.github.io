// The director: the device that keeps the film. It opens a pairing code, welcomes cameras, tells them all to
// take frame X at the same moment (each by its own clock), and stores what they send as that frame's pictures.
// Only the director stores anything; cameras keep a few pictures in memory for their onion skin.
import { create } from "zustand";
import type { Peer, CxTopic } from "@sloev/corvax";
import { makePeer, now, Wire } from "./net";
import { Assembler, clockOffset, leadTime, LINK, type Msg } from "./protocol";
import { newCode, pairTopic } from "./words";
import { addAngle, addFrame, addShot, commit, setProjectField, useStore } from "../state/store";
import { batch, set } from "../model/ops";
import { anglesOf, firstAngle } from "../model/resolve";
import { MAIN_ANGLE, type Shot } from "../model/types";
import { storage, P } from "../storage/storage";
import { uid } from "../lib/id";
import { t } from "../i18n";
import { toast } from "../ui/kit";

export const CODE_LIFE = 10 * 60e3;

export interface CamView {
  address: string;
  angle: string;
  name: string;
  online: boolean;
  rtt: number;
  /** the camera's latest small live picture (object URL) */
  peek?: string;
  /** pictures asked for and not yet stored */
  waiting: number;
}
interface LinkState {
  status: "off" | "starting" | "on" | "error";
  error?: string;
  code: number[] | null;
  codeUntil: number;
  cams: CamView[];
}
export const useDirector = create<LinkState>(() => ({ status: "off", code: null, codeUntil: 0, cams: [] }));
const put = (p: Partial<LinkState>) => useDirector.setState(p);

interface Cam {
  wire: Wire;
  angle: string;
  name: string;
  samples: { a: number; b: number; c: number }[];
  offset: number;
  rtt: number;
  asm: Assembler<{ kind: "put" | "peek"; frame?: string; w?: number; h?: number; at?: number }>;
  waiting: Set<string>;
  peek?: string;
  pinger?: ReturnType<typeof setInterval>;
}

class Director {
  peer: Peer | null = null;
  pid: string | null = null;
  private starting: Promise<void> | null = null;
  private cams = new Map<string, Cam>();
  private topic: CxTopic | null = null;
  private codeTimer: ReturnType<typeof setTimeout> | null = null;
  private wrong = 0;
  /** pictures that arrived before their frame exists (the first angle's picture makes the frame) */
  private early = new Map<string, { at: number; shots: Record<string, Shot> }>();

  /** go online for this film, so its cameras can (re)connect. Cheap to call again */
  start(pid: string) {
    if (this.pid === pid && this.starting) return this.starting;
    this.stop();
    this.pid = pid;
    put({ status: "starting", error: undefined });
    this.starting = (async () => {
      try {
        const peer = await makePeer(`film-${pid}`);
        if (this.pid !== pid) { peer.close(); return; }
        this.peer = peer;
        peer.accept(({ from, channel }) => this.incoming(from, new Wire(channel, from)), { protocol: LINK });
        await peer.publish();
        put({ status: "on" });
        this.refresh();
      } catch (e: any) {
        console.warn("[flikflak] director offline", e);
        put({ status: "error", error: String(e?.message || e) });
      }
    })();
    return this.starting;
  }
  stop() {
    this.closeCode();
    for (const c of this.cams.values()) { clearInterval(c.pinger); c.wire.close(); if (c.peek) URL.revokeObjectURL(c.peek); }
    this.cams.clear();
    this.peer?.close().catch(() => {});
    this.peer = null; this.pid = null; this.starting = null;
    this.early.clear();
    put({ status: "off", cams: [], code: null });
  }

  /** open a pairing code for 10 minutes */
  async openCode() {
    const pid = useStore.getState().project?.id;
    if (!pid) return;
    await this.start(pid);
    if (!this.peer) return;
    this.closeCode();
    const code = newCode();
    this.wrong = 0;
    put({ code, codeUntil: Date.now() + CODE_LIFE });
    try {
      const topic = await this.peer.topic(pairTopic(code));
      this.topic = topic;
      await topic.publish({ lease: CODE_LIFE });
      this.codeTimer = setTimeout(() => this.closeCode(), CODE_LIFE);
    } catch (e) {
      console.warn("[flikflak] pairing code not published", e);
      put({ code: null });
      toast(t("link.offline"));
    }
    const p = useStore.getState().project!;
    if (!p.multicam) setProjectField("multicam", { directorShoots: true }, "multicam");
  }
  closeCode() {
    if (this.codeTimer) clearTimeout(this.codeTimer);
    this.codeTimer = null;
    this.topic?.close().catch(() => {});
    this.topic = null;
    put({ code: null });
  }

  private incoming(from: string, wire: Wire) {
    const timer = setTimeout(() => wire.close(), 10000);
    wire.onMsg = (m) => {
      if (m.t !== "hello") return;
      clearTimeout(timer);
      this.hello(from, wire, m);
    };
  }

  private hello(from: string, wire: Wire, m: Extract<Msg, { t: "hello" }>) {
    const p = useStore.getState().project;
    if (!p || p.id !== this.pid) { wire.close(); return; }
    let angle = anglesOf(p).find((a) => a.from.kind === "peer" && a.from.peer === from);
    if (!angle) {
      const code = useDirector.getState().code;
      if (!code || !m.code || m.code.join(".") !== code.join(".")) {
        wire.send({ t: "bye", why: "code" });
        setTimeout(() => wire.close(), 500);
        // someone guessing codes: close this one
        if (++this.wrong >= 5) { this.closeCode(); toast(t("link.guessing")); }
        return;
      }
      if (anglesOf(p).length >= 8) { wire.send({ t: "bye", why: "full" }); setTimeout(() => wire.close(), 500); return; }
      const name = (m.name || "").slice(0, 30) || t("angles.name", { n: anglesOf(p).length + 1 });
      const id = addAngle({ name, from: { kind: "peer", peer: from, label: name } });
      angle = anglesOf(useStore.getState().project!).find((a) => a.id === id)!;
      toast(t("link.joined", { name }));
    }
    const old = this.cams.get(from);
    if (old) { clearInterval(old.pinger); old.wire.onClose = null; old.wire.close(); }
    const cam: Cam = { wire, angle: angle.id, name: angle.name, samples: [], offset: 0, rtt: 0, asm: new Assembler(), waiting: new Set(old?.waiting || []), peek: old?.peek };
    this.cams.set(from, cam);
    const list = anglesOf(useStore.getState().project!);
    const cur = useStore.getState().project!;
    wire.send({ t: "welcome", angle: angle.id, index: list.findIndex((a) => a.id === angle!.id), film: cur.name, width: cur.width, height: cur.height, onion: useStore.getState().prefs.onion });
    wire.onMsg = (x) => this.message(cam, x);
    wire.onBytes = (b) => this.bytes(cam, b);
    wire.onClose = () => { clearInterval(cam.pinger); if (this.cams.get(from) === cam) { this.refresh(); } };
    // learn the camera's clock now, and keep it fresh
    const ping = (n: number) => { for (let i = 0; i < n; i++) setTimeout(() => wire.send({ t: "ping", a: now() }), i * 120); };
    ping(6);
    cam.pinger = setInterval(() => ping(3), 20000);
    this.refresh();
  }

  private message(cam: Cam, m: Msg) {
    if (m.t === "pong") {
      cam.samples.push({ a: m.a, b: m.b, c: now() });
      if (cam.samples.length > 12) cam.samples.shift();
      const o = clockOffset(cam.samples);
      if (o) { cam.offset = o.offset; cam.rtt = o.rtt; }
      this.refresh();
    } else if (m.t === "put") {
      try { cam.asm.expect(m.id, m.n, m.size, { kind: "put", frame: m.frame, w: m.w, h: m.h, at: m.at }); } catch {}
    } else if (m.t === "peek") {
      try { cam.asm.expect(m.id, m.n, m.size, { kind: "peek" }); } catch {}
    } else if (m.t === "want-shoot") {
      this.onWantShoot?.();
    }
  }

  private bytes(cam: Cam, b: ArrayBuffer) {
    const done = cam.asm.add(b);
    if (!done) return;
    if (done.meta.kind === "peek") {
      if (cam.peek) URL.revokeObjectURL(cam.peek);
      cam.peek = URL.createObjectURL(new Blob([done.bytes as BlobPart], { type: "image/jpeg" }));
      this.refresh();
      return;
    }
    const { frame, w, h, at } = done.meta;
    if (!frame || !w || !h) return;
    this.store(cam, frame, { w, h, at: at || Date.now() }, done.bytes).catch((e) => console.error("[flikflak] picture not stored", e));
  }

  private async store(cam: Cam, frame: string, meta: { w: number; h: number; at: number }, bytes: Uint8Array) {
    const pid = this.pid;
    if (!pid) return;
    const sid = uid();
    const file = P.frame(pid, sid);
    await storage.write(file, bytes.buffer as ArrayBuffer);
    await storage.derive(file, { proxy: P.proxy(pid, sid), thumb: P.thumb(pid, sid) });
    if (this.pid !== pid) return;
    this.deliver(frame, cam.angle, { file, ...meta });
    cam.waiting.delete(frame);
    cam.wire.send({ t: "got", frame });
    this.refresh();
  }

  /** a picture for frame `frame` from `angle`: onto the frame, or the frame itself if it is the first angle's */
  private deliver(frame: string, angle: string, shot: Shot) {
    const s = useStore.getState();
    const p = s.project;
    if (!p || p.id !== this.pid) return;
    if (!anglesOf(p).some((a) => a.id === angle)) return; // the angle was removed meanwhile
    if (p.frames.some((f) => f.id === frame)) { addShot(frame, angle, shot); return; }
    const e = this.early.get(frame) || { at: Date.now(), shots: {} };
    if (angle === firstAngle(p)) {
      this.early.delete(frame);
      const shots = Object.keys(e.shots).length ? { shots: e.shots } : {};
      addFrame({ id: frame, file: shot.file, w: shot.w, h: shot.h, at: shot.at, hold: s.prefs.hold, ...shots }, { w: shot.w, h: shot.h });
      return;
    }
    e.shots[angle] = shot;
    this.early.set(frame, e);
    for (const [k, v] of this.early) if (Date.now() - v.at > 120e3) this.early.delete(k);
  }

  /** pictures that came before this device's own picture of the frame: they go into the new frame */
  takeEarly(frame: string): Record<string, Shot> {
    const e = this.early.get(frame);
    this.early.delete(frame);
    return e?.shots || {};
  }

  /** how long before a shot the cameras must be told: 0 with no cameras online */
  lead(): number { return leadTime([...this.cams.values()].filter((c) => c.wire.open && c.samples.length).map((c) => c.rtt)); }

  /** tell every camera online to take frame `frame` at director time `at` */
  fire(frame: string, at: number) {
    const p = useStore.getState().project;
    if (!p) return;
    const ids = new Set(anglesOf(p).map((a) => a.id));
    for (const c of this.cams.values()) {
      if (!c.wire.open || !ids.has(c.angle)) continue;
      if (c.wire.send({ t: "shoot", frame, at: at + c.offset })) c.waiting.add(frame);
    }
    this.refresh();
  }

  get online() { return [...this.cams.values()].filter((c) => c.wire.open).length; }

  /** a camera was removed from the film: tell it, and let it go */
  drop(address: string) {
    const c = this.cams.get(address);
    if (!c) return;
    c.wire.send({ t: "bye", why: "removed" });
    setTimeout(() => c.wire.close(), 300);
    this.cams.delete(address);
    this.refresh();
  }

  setOnion(onion: number) { for (const c of this.cams.values()) c.wire.send({ t: "set", onion }); }

  onWantShoot: (() => void) | null = null;

  private refresh() {
    const p = useStore.getState().project;
    const list = p ? anglesOf(p) : [];
    const cams: CamView[] = list.filter((a) => a.from.kind === "peer").map((a) => {
      const address = (a.from as { peer: string }).peer;
      const c = this.cams.get(address);
      return { address, angle: a.id, name: a.name, online: !!c?.wire.open, rtt: Math.round(c?.rtt || 0), peek: c?.peek, waiting: c?.waiting.size || 0 };
    });
    put({ cams });
  }
}

export const director = new Director();

/** whether this device's own camera is one of the film's angles. Only before the first frame: the first angle's pictures are the frames themselves */
export function setDirectorShoots(on: boolean) {
  const p = useStore.getState().project;
  if (!p || p.frames.length) return;
  const list = anglesOf(p);
  const has = list[0].id === MAIN_ANGLE;
  if (on === has) { setProjectField("multicam", { ...(p.multicam || {}), directorShoots: on }, "multicam"); return; }
  if (!on && list.length < 2) return;
  const angles = on ? [{ id: MAIN_ANGLE, name: "", from: { kind: "here" as const } }, ...list] : list.slice(1);
  commit(batch(set(["angles"], angles), set(["multicam"], { ...(p.multicam || {}), directorShoots: on })), "multicam");
}
/** does this device take a picture itself when the shutter is pressed */
export const directorShoots = (p: { multicam?: { directorShoots: boolean } }) => p.multicam?.directorShoots !== false;
