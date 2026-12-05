// Watching and editing the frames: play, step, hold, copy, delete, reorder.
import { useEffect, useRef } from "react";
import { useT } from "../../i18n";
import { currentFrameIndex, deleteFrame, duplicateFrame, moveFrame, setHold, setPlaying, setProjectField, setShowOriginal, setT, useStore } from "../../state/store";
import { duration, frameStarts, resolveAudio } from "../../model/resolve";
import { Player } from "../../audio/engine";
import { preview } from "../../render/preview";
import { Btn, Group, Seg, Toggle } from "../kit";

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

export function FilmSettings() {
  const t = useT();
  const p = useStore((s) => s.project)!;
  const showOriginal = useStore((s) => s.showOriginal);
  return (
    <div className="settings">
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
