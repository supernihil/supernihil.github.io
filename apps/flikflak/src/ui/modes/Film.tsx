// Watching and editing the frames: play, step, hold, copy, delete, reorder.
import { useEffect, useRef } from "react";
import { useT } from "../../i18n";
import { currentFrameIndex, deleteFrame, duplicateFrame, moveFrame, removeCut, setCut, setHold, setPlaying, setProjectField, setShowOriginal, setT, updateCut, useStore } from "../../state/store";
import { anglesOf, cutAt, duration, firstAngle, frameStarts, resolveAudio } from "../../model/resolve";
import { TRANSITIONS, type Project, type Transition } from "../../model/types";
import { Player } from "../../audio/engine";
import { preview } from "../../render/preview";
import { Btn, Group, Seg, Stepper, Toggle } from "../kit";

const player = new Player();

/** the play clock: advances t at the film's fps, with the sound started at the same moment */
export function usePlayback() {
  const playing = useStore((s) => s.playing);
  const raf = useRef(0);
  useEffect(() => {
    if (!playing) { player.stop(); return; }
    const p = useStore.getState().project!;
    const total = duration(p);
    let from = useStore.getState().t;
    if (from >= total - 1) from = 0;
    let t0 = performance.now();
    let stopped = false;
    // sound first: its start time is the clock's zero
    player.start(resolveAudio(p), from / p.fps).then(() => { t0 = performance.now() + 50; }).catch(() => {});
    const tick = (now: number) => {
      if (stopped) return;
      const f = from + Math.floor(((now - t0) / 1000) * p.fps);
      if (f >= total) {
        // loop
        from = 0;
        t0 = now;
        player.start(resolveAudio(useStore.getState().project!), 0).then(() => { t0 = performance.now() + 50; });
        setT(0);
      } else if (f >= 0 && f !== useStore.getState().t) setT(f);
      raf.current = requestAnimationFrame(tick);
    };
    raf.current = requestAnimationFrame(tick);
    // cut-outs are computed ahead so playback does not wait for them
    if (p.tracks.some((tr) => tr.keyed)) preview.warmMattes(from, total, { width: 854, height: 480, quality: "preview" }).catch(() => {});
    return () => { stopped = true; cancelAnimationFrame(raf.current); player.stop(); };
  }, [playing]);
}

export function FilmBar() {
  const t = useT();
  const p = useStore((s) => s.project)!;
  const time = useStore((s) => s.t);
  const playing = useStore((s) => s.playing);
  const i = currentFrameIndex();
  const f = p.frames[i];
  const starts = frameStarts(p.frames);
  return (
    <>
      <div className="bar-row film-row">
        <Btn icon={playing ? "pause" : "play"} label={playing ? t("film.pause") : t("film.play")} tone="primary" iconOnly onClick={() => setPlaying(!playing)} className="play" />
        <span className="counter" aria-live="off">{time + 1}/{duration(p)}</span>
        {anglesOf(p).length > 1 && f && <CameraPick p={p} i={i} />}
      </div>
      {/* tools for the chosen frame: their own row on phones, so nothing scrolls under the ••• button */}
      {f && !playing && (
        <div className="bar-row frame-tools" role="group" aria-label={t("film.frame")}>
          <span className="hold" role="group" aria-label={t("film.hold")}>
            <Btn icon="minus" label={t("film.shorter")} iconOnly small disabled={f.hold <= 1} onClick={() => setHold(i, f.hold - 1)} />
            <b title={t("film.hold")}>×{f.hold}</b>
            <Btn icon="plus" label={t("film.longer")} iconOnly small onClick={() => setHold(i, f.hold + 1)} />
          </span>
          <Btn icon="left" label={t("film.moveLeft")} iconOnly small disabled={i <= 0} onClick={() => { moveFrame(i, i - 1); setT(starts[i - 1]); }} />
          <Btn icon="right" label={t("film.moveRight")} iconOnly small disabled={i >= p.frames.length - 1} onClick={() => { moveFrame(i, i + 1); setT(frameStarts(useStore.getState().project!.frames)[i + 1]); }} />
          <Btn icon="copy" label={t("film.copy")} iconOnly small onClick={() => duplicateFrame(i)} />
          <Btn icon="trash" label={t("film.delete")} iconOnly small tone="danger" onClick={() => deleteFrame(i)} />
        </div>
      )}
    </>
  );
}

let lastTransition: Transition = "cut";
let lastLen = 6;
/** the cut that starts on frame i, if any */
export const cutOn = (p: Project, i: number) => p.frames[i] && p.cut?.find((c) => c.frame === p.frames[i].id);
/** the angle seen just before frame i */
const angleBefore = (p: Project, i: number) => (i > 0 ? cutAt(p, frameStarts(p.frames)[i] - 1).angle : firstAngle(p));

/** from this frame on, show camera `angle`. Choosing the camera that was already showing removes the cut */
export function cutTo(i: number, angle: string) {
  const p = useStore.getState().project!;
  const here = cutOn(p, i);
  if (angle === angleBefore(p, i)) { if (here) removeCut(here.id); return; }
  setCut(i, angle, here?.transition || lastTransition, here?.len || lastLen);
}

/** one button per camera: tap one, and the film shows that camera from this frame on */
function CameraPick({ p, i }: { p: Project; i: number }) {
  const t = useT();
  const now = cutAt(p, frameStarts(p.frames)[i]).angle;
  return (
    <span className="cam-pick" role="group" aria-label={t("cut.which")}>
      {anglesOf(p).map((a, n) => (
        <button key={a.id} className={`cam-pick-b c${n % 8} ${now === a.id ? "on" : ""}`} aria-pressed={now === a.id} onClick={() => cutTo(i, a.id)} title={t("cut.to", { name: a.name || t("angles.name", { n: n + 1 }) })} aria-label={t("cut.to", { name: a.name || t("angles.name", { n: n + 1 }) })}>
          {n + 1}
        </button>
      ))}
    </span>
  );
}

function CutSettings() {
  const t = useT();
  const p = useStore((s) => s.project)!;
  useStore((s) => s.t);
  const i = currentFrameIndex();
  const c = cutOn(p, i);
  return (
    <Group title={t("cut.title")}>
      {!c ? <p className="note">{t("cut.help")}</p> : (
        <>
          <Seg label={t("cut.how")} value={c.transition} onChange={(v) => { lastTransition = v; updateCut(c.id, { transition: v }); }} options={TRANSITIONS.map((x) => ({ value: x, label: t("cut." + x) }))} />
          {c.transition !== "cut" && <Stepper label={t("cut.len")} value={c.len} min={1} max={48} onChange={(v) => { lastLen = v; updateCut(c.id, { len: v }, "cut-len"); }} />}
          <Btn icon="trash" label={t("cut.remove")} small onClick={() => removeCut(c.id)} />
        </>
      )}
    </Group>
  );
}

export function FilmSettings() {
  const t = useT();
  const p = useStore((s) => s.project)!;
  const showOriginal = useStore((s) => s.showOriginal);
  return (
    <div className="settings">
      {anglesOf(p).length > 1 && <CutSettings />}
      <Group title={t("film.speed")}>
        <Seg label={t("film.fps")} value={p.fps} onChange={(v) => setProjectField("fps", v, "fps")} options={[6, 8, 10, 12, 15, 24].map((v) => ({ value: v, label: `${v}` }))} />
        <p className="note">{t("film.fpsHelp", { s: (duration(p) / p.fps).toFixed(1) })}</p>
      </Group>
      <Group title={t("film.view")}>
        <Toggle label={t("film.original")} icon="eye" value={showOriginal} onChange={setShowOriginal} />
      </Group>
      <Group title={t("film.name")}>
        <input className="text-input" value={p.name} maxLength={60} onChange={(e) => setProjectField("name", e.target.value, "rename", "name")} aria-label={t("film.name")} />
      </Group>
    </div>
  );
}
