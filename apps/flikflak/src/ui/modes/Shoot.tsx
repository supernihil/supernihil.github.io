// Shooting. The shutter path is: grab the picture → storage worker writes the JPEG → journal record → index.
// It never waits for the preview: the live view and its matte are drawn by another worker and can drop frames,
// the shutter cannot.
import { useEffect, useMemo, useRef, useState } from "react";
import qrcode from "qrcode-generator";
import { useT, t as tr, currentLanguage } from "../../i18n";
import { voiceSupported } from "../../capture/voice";
import { Camera, cameras } from "../../capture/camera";
import { keyTrigger, midiTrigger } from "../../capture/triggers";
import { SoundShutter, type Meter } from "../../audio/sound-shutter";
import { addAngle, addFrame, commit, removeAngle, flush, followCamera, logLatency, setMatte, setPrefs, setShape, useStore } from "../../state/store";
import { storage, P } from "../../storage/storage";
import { uid } from "../../lib/id";
import { ins, set } from "../../model/ops";
import { anglesOf } from "../../model/resolve";
import { MAIN_ANGLE, type Shot } from "../../model/types";
import { preview } from "../../render/preview";
import { Icon } from "../Icon";
import { Btn, Group, Seg, Slider, Stepper, Toggle, toast, Progress } from "../kit";
import { audioCtx } from "../../audio/engine";
import { director, directorShoots, setDirectorShoots, useDirector } from "../../link/director";
import { codeWords } from "../../link/words";
import { toggleAngleLayout, useAngleView } from "../AngleTiles";
import { now } from "../../link/net";

export interface ShootApi {
  camera: Camera | null;
  starting: boolean;
  error: string | null;
  start: () => void;
  shoot: () => void;
  plate: () => Promise<void>;
  flash: number;
  sound: SoundShutter;
  meter: Meter;
  armed: boolean;
  setArmed: (v: boolean) => void;
  devices: MediaDeviceInfo[];
  locked: boolean;
  lock: (v: boolean) => void;
  /** the other cameras on this device, by angle id */
  extra: Map<string, Camera>;
}

const sound = new SoundShutter();
let click: AudioBuffer | null = null;
function playClick() {
  const c = audioCtx();
  if (!click) {
    click = c.createBuffer(1, Math.round(c.sampleRate * 0.03), c.sampleRate);
    const d = click.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.sin(i * 0.9) * Math.exp(-i / 120) * 0.4;
  }
  const s = c.createBufferSource();
  s.buffer = click;
  s.connect(c.destination);
  s.start();
}

export function p99(xs: number[]) {
  if (!xs.length) return 0;
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.ceil(s.length * 0.99) - 1)];
}

export function useShoot(active: boolean): ShootApi {
  const prefs = useStore((s) => s.prefs);
  const [camera, setCamera] = useState<Camera | null>(null);
  const [starting, setStarting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [flash, setFlash] = useState(0);
  const [meter, setMeter] = useState<Meter>({ level: 0, score: 0 });
  const [armed, setArmedState] = useState(false);
  const [devices, setDevices] = useState<MediaDeviceInfo[]>([]);
  const [locked, setLocked] = useState(false);
  const cam2 = useRef<Camera | null>(null);
  // the film's other angles that are cameras on this device
  const extra = useRef(new Map<string, Camera>());
  const [, setExtraN] = useState(0);
  const local = useStore((s) => s.project ? anglesOf(s.project).slice(1).filter((a) => a.from.kind === "here").map((a) => `${a.id}=${(a.from as any).cameraId || ""}`).join(",") : "");
  const chain = useRef<Promise<void>>(Promise.resolve());
  const camRef = useRef<Camera | null>(null);
  camRef.current = camera;

  async function start() {
    if (starting) return;
    setStarting(true);
    setError(null);
    try {
      if (prefs.soundShutter) audioCtx(); // allowed now: we are inside a tap
      const c = camRef.current || new Camera();
      await c.start({ deviceId: prefs.cameraId, audio: prefs.soundShutter });
      setCamera(c);
      // warm the shutter path (bitmap grab and JPEG encoder) so the first picture is as quick as the rest
      c.grab().then((b) => storage.warm(b)).catch(() => {});
      setDevices(await cameras());
      if (prefs.soundShutter && c.stream) { await sound.load(); await sound.connect(c.stream); }
      if (prefs.cam2Id && prefs.cam2Id !== prefs.cameraId) {
        cam2.current ??= new Camera();
        await cam2.current.start({ deviceId: prefs.cam2Id, audio: false }).catch(() => { cam2.current = null; });
      }
    } catch (e: any) {
      setError(e?.name === "NotAllowedError" ? "denied" : e?.name === "NotFoundError" ? "none" : "failed");
    } finally { setStarting(false); }
  }

  // open and close the other local cameras as angles come and go
  async function syncExtra() {
    const want = new Map(local ? local.split(",").map((x) => x.split("=") as [string, string]) : []);
    for (const [id, c] of extra.current) if (!want.has(id) || !camRef.current) { c.stop(); extra.current.delete(id); }
    if (camRef.current) for (const [id, deviceId] of want) {
      if (extra.current.has(id)) continue;
      const c = new Camera();
      extra.current.set(id, c);
      await c.start({ deviceId: deviceId || undefined, audio: false }).catch((e) => { console.warn("[flikflak] camera for an angle did not start", e); extra.current.delete(id); });
    }
    setExtraN(extra.current.size);
  }
  useEffect(() => { if (active && camera) syncExtra(); }, [local, camera, active]);

  // the camera runs only while shooting
  useEffect(() => {
    if (!active) {
      camRef.current?.stop();
      for (const c of extra.current.values()) c.stop();
      extra.current.clear();
      cam2.current?.stop();
      sound.disconnect();
      setArmedState(false);
      setCamera(null);
    }
  }, [active]);
  // restart with or without the microphone / other camera when those settings change
  useEffect(() => { if (active && camRef.current) start(); }, [prefs.cameraId, prefs.soundShutter, prefs.cam2Id]);
  useEffect(() => () => { camRef.current?.stop(); cam2.current?.stop(); for (const c of extra.current.values()) c.stop(); sound.disconnect(); }, []);
  // turning the phone turns the camera picture: an "auto" film with no pictures yet turns with it
  useEffect(() => {
    if (!camera) return;
    const v = camera.video;
    const follow = () => followCamera(camera.size);
    follow();
    v.addEventListener("resize", follow);
    return () => v.removeEventListener("resize", follow);
  }, [camera]);

  function shoot() {
    const c = camRef.current;
    const s = useStore.getState();
    if (!s.project) return;
    const own = directorShoots(s.project);
    if (own && !c) return;
    const t0 = performance.now();
    const pid = s.project.id;
    // one id for the frame on every camera; paired cameras are told first and all take it at the same moment
    const id = uid();
    const linked = director.pid === pid && director.online > 0;
    const lead = linked ? director.lead() : 0;
    if (linked) director.fire(id, now() + lead);
    if (s.prefs.shutterSound) { sound.hold(400); try { playClick(); } catch {} }
    setFlash((n) => n + 1);
    if (!own || !c) return;
    // every camera on this device at the same moment
    const grabAll = () => ({
      grab: c.grab(),
      grab2: cam2.current ? cam2.current.grab().catch(() => null) : Promise.resolve(null),
      grabs: [...extra.current].map(([angle, cam]) => ({ angle, bmp: cam.grab().catch(() => null) })),
    });
    const g = lead ? new Promise<ReturnType<typeof grabAll>>((r) => setTimeout(() => r(grabAll()), lead)) : Promise.resolve(grabAll());
    // writes happen in order, one after the other, so frames keep the order they were shot in
    chain.current = chain.current.then(async () => {
      try {
        const { grab, grab2, grabs } = await g;
        const bmp = await grab;
        const tg = performance.now();
        const r = await storage.still(bmp, { file: P.frame(pid, id), proxy: P.proxy(pid, id), thumb: P.thumb(pid, id) });
        let bg: string | undefined;
        const b2 = await grab2;
        if (b2) { const bid = `${id}-bg`; await storage.still(b2, { file: P.frame(pid, bid), proxy: P.proxy(pid, bid), thumb: P.thumb(pid, bid) }); bg = P.frame(pid, bid); }
        const shots: Record<string, Shot> = {};
        for (const g of grabs) {
          const b = await g.bmp;
          if (!b) continue;
          const sid = uid();
          const sr = await storage.still(b, { file: P.frame(pid, sid), proxy: P.proxy(pid, sid), thumb: P.thumb(pid, sid) });
          shots[g.angle] = { file: P.frame(pid, sid), w: sr.w, h: sr.h, at: Date.now() };
        }
        if (useStore.getState().project?.id !== pid) return;
        // pictures from paired cameras that came in before this one
        if (linked) Object.assign(shots, director.takeEarly(id));
        const ts = performance.now();
        addFrame({ id, file: P.frame(pid, id), w: r.w, h: r.h, at: Date.now(), hold: useStore.getState().prefs.hold, ...(bg ? { bg } : {}), ...(Object.keys(shots).length ? { shots } : {}) }, { w: r.w, h: r.h });
        await flush();
        const ms = performance.now() - t0 - lead;
        logLatency(ms);
        (globalThis as any).__flikflakTiming?.push({ grab: tg - t0, still: ts - tg, enc: r.encodeMs, commit: performance.now() - ts });
        // first frame of a cut-out film: let auto-selection look at it
        const p = useStore.getState().project!;
        if (p.frames.length === 1 && p.matte.mode === "auto" && !p.matte.decided) autoDecide();
      } catch (e) { console.error(e); toast("⚠ " + String((e as any)?.message || e)); }
    });
  }
  const shootRef = useRef(shoot);
  shootRef.current = shoot;
  const own = useStore((x) => (x.project ? directorShoots(x.project) : true));
  // a camera phone asked for a picture
  useEffect(() => {
    if (!active) return;
    director.onWantShoot = () => shootRef.current();
    return () => { director.onWantShoot = null; };
  }, [active]);

  async function plate() {
    const c = camRef.current;
    const s = useStore.getState();
    if (!c || !s.project) return;
    const pid = s.project.id;
    const bmp = await c.grab();
    setFlash((n) => n + 1);
    const id = uid();
    const r = await storage.still(bmp, { file: P.plate(pid, id), proxy: P.proxy(pid, id), thumb: P.thumb(pid, id) });
    const p = useStore.getState().project!;
    commit(ins(["plates"], p.plates.length, { id, file: P.plate(pid, id), w: r.w, h: r.h, at: Date.now() }), "clean plate");
    await flush();
    // with three or more plates, a median removes anything that was only in some of them
    const pl = useStore.getState().project!.plates.slice(-5);
    if (pl.length >= 3) {
      const mid = `median-${uid()}`;
      const out = P.plate(pid, mid);
      await preview.median(pl.map((x) => x.file), out);
      await storage.derive(out, { proxy: P.proxy(pid, mid), thumb: P.thumb(pid, mid) });
      commit(set(["plateMedian"], out), "plate median");
    }
    if (useStore.getState().project!.matte.mode === "auto") autoDecide();
  }

  function setArmed(v: boolean) {
    if (v && !sound.fp) { toast(tr("sound.calibrateFirst")); return; }
    sound.arm(v);
    setArmedState(v);
  }

  // shutter keys, MIDI, sound
  useEffect(() => {
    if (!camera && (own || !active)) return;
    const fire = () => shootRef.current();
    const offKeys = keyTrigger(fire);
    let offMidi: (() => void) | null = null;
    midiTrigger(fire).then((f) => (offMidi = f));
    sound.onFire = fire;
    sound.onMeter = setMeter;
    return () => { offKeys(); offMidi?.(); sound.onFire = undefined; sound.onMeter = undefined; };
  }, [camera, own, active]);

  return {
    camera, starting, error, start, shoot, plate, flash, sound, meter, armed, setArmed, devices, locked, extra: extra.current,
    lock: async (v) => { const ok = await camRef.current?.lock(v); setLocked(!!ok && v); if (!ok) toast(tr("shoot.noLock")); },
  };
}

/** auto-select the matte source from the latest frame, and journal the decision */
export async function autoDecide() {
  const p = useStore.getState().project;
  if (!p || !p.frames.length) return null;
  const f = p.frames[p.frames.length - 1];
  try {
    const d = await preview.decide(P.proxy(p.id, f.id), p.plates.length > 0 || !!p.plateMedian, p.matte.params.tolerance, p.matte.params.softness);
    const cur = useStore.getState().project!;
    const params = d.keyColor ? { ...cur.matte.params, keyColor: d.keyColor } : cur.matte.params;
    console.info("[flikflak] matte auto-select:", d.source, "—", d.why);
    commit(set(["matte"], { ...cur.matte, decided: { source: d.source, why: d.why, at: Date.now() }, params }), "auto matte");
    return d;
  } catch (e) { console.warn(e); return null; }
}

/** In the picture area until the camera is on: one big button, and what to do if the camera was refused. */
export function CameraCard({ shoot: s }: { shoot: ShootApi }) {
  const t = useT();
  return (
    <div className="cam-card">
      <Icon name="camera" size={56} />
      <h2>{t(s.error === "denied" ? "shoot.deniedTitle" : "shoot.askTitle")}</h2>
      <p>{t(s.error ? "shoot.error." + s.error : "shoot.askText")}</p>
      <Btn icon="camera" label={s.starting ? t("shoot.starting") : s.error ? t("shoot.retry") : t("shoot.allow")} tone="primary" big disabled={s.starting} onClick={s.start} />
    </div>
  );
}

export function ShootBar({ shoot: s }: { shoot: ShootApi }) {
  const t = useT();
  const prefs = useStore((x) => x.prefs);
  const frames = useStore((x) => x.project!.frames.length);
  const [flashOn, setFlashOn] = useState(false);
  useEffect(() => { if (!s.flash) return; setFlashOn(true); const k = setTimeout(() => setFlashOn(false), 120); return () => clearTimeout(k); }, [s.flash]);

  const own = useStore((x) => directorShoots(x.project!));
  const angles = useStore((x) => anglesOf(x.project!).length);
  const layout = useAngleView((x) => x.layout);
  if (!s.camera && own) return <p className="bar-note">{t("shoot.off")}</p>;
  return (
    <div className="bar-row shoot-row">
      <Btn icon="onion" label={t("shoot.onion")} iconOnly active={prefs.onion > 0} onClick={() => setPrefs({ onion: prefs.onion > 0 ? 0 : 2 })} />
      {prefs.soundShutter && <Btn icon="ear" label={t("shoot.listen")} iconOnly active={s.armed} onClick={() => s.setArmed(!s.armed)} className={s.armed ? "listening" : ""} />}
      <button className={`shutter ${flashOn ? "flash" : ""}`} onClick={s.shoot} aria-label={t("shoot.shutter")} title={`${t("shoot.shutter")} (Space)`}>
        <span className="shutter-count" aria-live="polite">{frames}</span>
      </button>
      <Btn icon="phone" label={t("link.pair")} iconOnly onClick={() => { director.openCode(); dispatchEvent(new Event("flikflak:drawer")); }} />
      {angles > 1 && <Btn icon="grid" label={t(layout === "grid" ? "angles.focusView" : "angles.gridView")} iconOnly active={layout === "grid"} onClick={toggleAngleLayout} />}
      {s.armed && <span className="meter" aria-label={t("shoot.match")} title={t("shoot.match")}><i style={{ height: `${Math.round(s.meter.score * 100)}%` }} className={s.meter.score >= s.sound.opts.threshold ? "hit" : ""} /></span>}

    </div>
  );
}

function Calibrate({ s }: { s: ShootApi }) {
  const t = useT();
  const [mode, setMode] = useState<"shape" | "tone">(s.sound.fp?.mode || "shape");
  const [step, setStep] = useState<number | null>(null);
  const [done, setDone] = useState(!!s.sound.fp);
  const run = async () => {
    if (!s.camera?.hasAudio) { toast(t("sound.needMic")); return; }
    const takes: Float32Array[] = [];
    let sr = 48000;
    s.setArmed(false);
    for (let i = 0; i < 3; i++) {
      setStep(i + 1);
      const r = await s.sound.record(1.5);
      takes.push(r.take);
      sr = r.sr;
    }
    try { await s.sound.calibrate(takes, sr, mode); setDone(true); toast(t("sound.calibrated")); }
    catch { toast(t("sound.noSound")); }
    setStep(null);
  };
  return (
    <>
      <Seg label={t("sound.kind")} value={mode} onChange={setMode} options={[{ value: "shape", label: t("sound.clap"), icon: "clap" }, { value: "tone", label: t("sound.whistle"), icon: "music" }]} />
      <Btn icon="mic" label={step ? t("sound.take", { n: step }) : done ? t("sound.recalibrate") : t("sound.calibrate")} tone={done ? undefined : "primary"} disabled={step !== null} onClick={run} />
      {step !== null && <Progress value={(step - 1) / 3} label={t("sound.calibrate")} />}
      {done && <Slider label={t("sound.sensitivity")} value={Math.round((1 - s.sound.opts.threshold) * 100)} min={2} max={40} onChange={(v) => s.sound.setOptions({ threshold: 1 - v / 100 })} format={(v) => `${v}`} />}
      {s.armed && <div className="meter wide" aria-hidden><i style={{ width: `${Math.round(s.meter.score * 100)}%` }} className={s.meter.score >= s.sound.opts.threshold ? "hit" : ""} /></div>}
    </>
  );
}

/** the film's cameras: this one, more webcams on this device, and paired phones */
function Angles({ s }: { s: ShootApi }) {
  const t = useT();
  const project = useStore((x) => x.project)!;
  const prefs = useStore((x) => x.prefs);
  const link = useDirector();
  const list = anglesOf(project);
  const used = new Set([prefs.cameraId || "", ...list.map((a) => (a.from.kind === "here" ? a.from.cameraId || "" : ""))]);
  const free = s.devices.filter((d) => !used.has(d.deviceId));
  const peers = new Map(link.cams.map((c) => [c.angle, c]));
  const own = directorShoots(project);
  const name = (a: (typeof list)[number], i: number) => a.name || t("angles.name", { n: i + 1 });
  return (
    <Group title={t("angles.title")}>
      <p className="note">{t("angles.help")}</p>
      <ul className="angle-list">
        {list.map((a, i) => {
          const peer = peers.get(a.id);
          const state = a.id === MAIN_ANGLE ? t("angles.this") : peer ? t(peer.online ? "link.online" : "link.away") : a.from.kind === "here" && !s.extra.has(a.id) && s.camera ? t("angles.off") : "";
          return (
            <li key={a.id}>
              <Icon name={a.from.kind === "peer" ? "phone" : "camera"} size={18} />
              {a.from.kind === "peer" && <i className={`dot ${peer?.online ? "on" : ""}`} aria-hidden />}
              <span>{name(a, i)}{state ? ` · ${state}` : ""}</span>
              {i > 0 && <Btn icon="trash" small iconOnly tone="ghost" label={t("angles.remove", { name: name(a, i) })} onClick={() => { if (a.from.kind === "peer") director.drop(a.from.peer); removeAngle(a.id); }} />}
            </li>
          );
        })}
      </ul>
      {!link.code && (
        <Btn icon="phone" label={t("link.pair")} disabled={link.status === "starting"} onClick={() => director.openCode()} />
      )}
      {link.status === "error" && <p className="note warn">{t("link.offline")}</p>}
      {project.multicam && !project.frames.length && (own ? list.length > 1 : true) && (
        <Toggle label={t("link.shootHere")} icon="camera" value={own} onChange={setDirectorShoots} />
      )}
      {free.length > 0 && (
        <label className="field"><span>{t("angles.add")}</span>
          <select value="" onChange={(e) => {
            const d = s.devices.find((x) => x.deviceId === e.target.value);
            if (!d) return;
            addAngle({ name: t("angles.name", { n: list.length + 1 }), from: { kind: "here", cameraId: d.deviceId } });
          }}>
            <option value="">…</option>
            {free.map((d, i) => <option key={d.deviceId} value={d.deviceId}>{d.label || `${t("shoot.camera")} ${i + 1}`}</option>)}
          </select>
        </label>
      )}
    </Group>
  );
}

/** the open pairing code: three words to read out, and the same as a QR code */
function Pairing({ code, until }: { code: number[]; until: number }) {
  const t = useT();
  const [left, setLeft] = useState(() => until - Date.now());
  useEffect(() => { const k = setInterval(() => setLeft(until - Date.now()), 1000); return () => clearInterval(k); }, [until]);
  const words = codeWords(code, currentLanguage());
  const url = `${location.origin}${location.pathname}#/join/${words.join(".")}`;
  const svg = useMemo(() => { const q = qrcode(0, "M"); q.addData(url); q.make(); return q.createSvgTag({ cellSize: 4, margin: 2, scalable: true }); }, [url]);
  return (
    <div className="pairing" role="status">
      <p className="note">{t("link.pairHelp")}</p>
      <p className="pair-words" data-code={code.join(".")}>{words.map((w) => <b key={w}>{w}</b>)}</p>
      <div className="pair-qr" aria-label={t("link.qr")} role="img" dangerouslySetInnerHTML={{ __html: svg }} />
      <p className="note small">{t("link.until", { m: Math.max(1, Math.ceil(left / 60000)) })}</p>
      <Btn icon="close" label={t("link.stop")} small onClick={() => director.closeCode()} />
    </div>
  );
}

function VoiceHelp() {
  const t = useT();
  // (the speech engine is only touched when the microphone button is tapped, never just to show this)
  return (
    <Group title={t("voice.title")}>
      <p className="note">{t("voice.help")}</p>
      <p className="note small">{t("voice.privacy")}</p>
    </Group>
  );
}

export function ShootSettings({ shoot: s }: { shoot: ShootApi }) {
  const t = useT();
  const prefs = useStore((x) => x.prefs);
  const project = useStore((x) => x.project)!;
  const latencies = useStore((x) => x.latencies);
  const code = useDirector((x) => x.code);
  const until = useDirector((x) => x.codeUntil);
  return (
    <div className="settings">
      {code && <Group title={t("link.pair")}><Pairing code={code} until={until} /></Group>}
      {voiceSupported() && <VoiceHelp />}
      <Group title={t("shoot.onion")}>
        <Stepper label={t("shoot.layers")} value={prefs.onion} min={0} max={10} onChange={(v) => setPrefs({ onion: v })} />
        <Slider label={t("shoot.opacity")} value={Math.round(prefs.onionOpacity * 100)} min={10} max={90} onChange={(v) => setPrefs({ onionOpacity: v / 100 })} format={(v) => `${v}%`} />
      </Group>
      <Group title={t("shoot.guides")}>
        <Toggle label={t("shoot.thirds")} icon="grid" value={prefs.guides.thirds} onChange={(v) => setPrefs({ guides: { ...prefs.guides, thirds: v } })} />
        <Toggle label={t("shoot.centre")} icon="plus" value={prefs.guides.centre} onChange={(v) => setPrefs({ guides: { ...prefs.guides, centre: v } })} />
        <Toggle label={t("shoot.safe")} icon="film" value={prefs.guides.safe} onChange={(v) => setPrefs({ guides: { ...prefs.guides, safe: v } })} />
      </Group>
      <Group title={t("shape.title")}>
        <Seg label={t("shape.title")} value={project.shape || "auto"} onChange={(v) => setShape(v, s.camera?.size)}
          options={[{ value: "auto", label: t("shape.auto") }, { value: "landscape", label: t("shape.landscape") }, { value: "portrait", label: t("shape.portrait") }, { value: "square", label: t("shape.square") }]} />
        <p className="note">{t(project.shape && project.shape !== "auto" ? "shape.fixedHelp" : project.frames.length ? "shape.autoDone" : "shape.autoHelp")}</p>
      </Group>
      <Angles s={s} />
      <Group title={t("shoot.frame")}>
        <Seg label={t("shoot.hold")} value={prefs.hold} onChange={(v) => setPrefs({ hold: v })} options={[{ value: 1, label: t("shoot.ones") }, { value: 2, label: t("shoot.twos") }, { value: 3, label: t("shoot.threes") }]} />
      </Group>
      <Group title={t("shoot.plate")}>
        <p className="note">{t("shoot.plateHelp")}</p>
        <Btn icon="plate" label={t("shoot.takePlate", { n: project.plates.length })} disabled={!s.camera} onClick={s.plate} />
      </Group>
      <Group title={t("shoot.camera")}>
        {s.devices.length > 1 && (
          <label className="field"><span>{t("shoot.which")}</span>
            <select value={prefs.cameraId || ""} onChange={(e) => setPrefs({ cameraId: e.target.value || undefined })}>
              <option value="">{t("shoot.default")}</option>
              {s.devices.map((d, i) => <option key={d.deviceId} value={d.deviceId}>{d.label || `${t("shoot.camera")} ${i + 1}`}</option>)}
            </select>
          </label>
        )}
        {s.devices.length > 1 && (
          <label className="field"><span>{t("shoot.cam2")}</span>
            <select value={prefs.cam2Id || ""} onChange={(e) => setPrefs({ cam2Id: e.target.value || undefined })}>
              <option value="">{t("shoot.none")}</option>
              {s.devices.map((d, i) => <option key={d.deviceId} value={d.deviceId}>{d.label || `${t("shoot.camera")} ${i + 1}`}</option>)}
            </select>
          </label>
        )}
        <Toggle label={t("shoot.lock")} icon="lock" value={s.locked} onChange={s.lock} />
        <Toggle label={t("shoot.click")} icon="sound" value={prefs.shutterSound} onChange={(v) => setPrefs({ shutterSound: v })} />
      </Group>
      <Group title={t("sound.shutter")}>
        <Toggle label={t("sound.useShutter")} icon="ear" value={prefs.soundShutter} onChange={(v) => { if (v) audioCtx(); setPrefs({ soundShutter: v }); }} />
        {prefs.soundShutter && s.camera && <Calibrate s={s} />}
      </Group>
      {project.matte.mode !== "off" && project.tracks.some((tr) => tr.keyed) && (
        <Group title={t("shoot.cutout")}>
          <Btn icon="wand" label={t("bg.redecide")} onClick={() => { setMatte({ decided: undefined }); autoDecide(); }} />
        </Group>
      )}
      <p className="note small">{t("shoot.latencyNote", { last: Math.round(latencies[latencies.length - 1] || 0), p99: Math.round(p99(latencies)), n: latencies.length })}</p>
    </div>
  );
}
