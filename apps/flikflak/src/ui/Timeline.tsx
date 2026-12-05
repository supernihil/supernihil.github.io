// The timeline: one column per output frame. The camera row shows the stills (a held still spans several
// columns); every other layer is a bar that can be dragged to move it and stretched at either end.
import { useEffect, useRef } from "react";
import { anglesOf, cutAt, duration, frameStarts, shotOf } from "../model/resolve";
import { idOf } from "../storage/storage";
import type { Clip, Track } from "../model/types";
import { select, setMode, setT, updateClip, useStore, type Mode } from "../state/store";
import { useThumb } from "./thumbs";
import { useT } from "../i18n";
import { Icon } from "./Icon";
import { SFX } from "../audio/sfx";

const CELL = 52;

function FrameCell({ pid, id, hold, start, on, index, cls = "", label }: { pid: string; id?: string; hold: number; start: number; on: boolean; index: number; cls?: string; label?: string }) {
  const t = useT();
  const url = useThumb(id ? `projects/${pid}/cache/thumb/${id}.jpg` : undefined);
  return (
    <button className={`tl-frame ${on ? "on" : ""} ${cls}`} style={{ width: hold * CELL - 4 }} onClick={() => setT(start)} aria-label={label || t("tl.frame", { n: index + 1 })} aria-current={on}>
      {url ? <img src={url} alt="" draggable={false} /> : <i />}
      <span className="tl-num">{index + 1}{hold > 1 ? ` ×${hold}` : ""}</span>
    </button>
  );
}

const TRACK_ICON: Record<string, string> = { text: "text", image: "image", "overlay-video": "video", audio: "music", background: "bg", plate: "plate", effect: "sparkle" };
const MODE_OF: Record<string, Mode> = { text: "draw", image: "draw", "overlay-video": "draw", audio: "sound", background: "background", effect: "draw" };

function clipLabel(track: Track, c: Clip, assets: { id: string; name: string }[], t: (k: string) => string) {
  const s = c.src;
  if (s.kind === "text") return s.text.split("\n")[0] || "…";
  if (s.kind === "asset") { const a = assets.find((x) => x.id === s.id); const sfx = SFX.find((x) => a?.name === "sfx:" + x.id); return sfx ? sfx.emoji : a?.name || track.name; }
  if (s.kind === "shape") return s.shape;
  if (s.kind === "solid" || s.kind === "gradient") return t("track.background");
  return track.name;
}

function Bar({ track, c, total }: { track: Track; c: Clip; total: number }) {
  const t = useT();
  const selected = useStore((s) => s.selected === c.id);
  const assets = useStore((s) => s.project!.assets);
  const whole = c.len <= 0;
  const left = whole ? 0 : c.start * CELL, width = (whole ? total : c.len) * CELL - 4;
  const drag = useRef<{ kind: "move" | "l" | "r"; x0: number; start: number; len: number; offset: number; moved: boolean } | null>(null);
  const down = (kind: "move" | "l" | "r") => (e: React.PointerEvent) => {
    e.stopPropagation();
    if (whole && kind !== "move") return;
    (e.currentTarget as Element).setPointerCapture(e.pointerId);
    drag.current = { kind, x0: e.clientX, start: c.start, len: c.len, offset: c.offset, moved: false };
  };
  const move = (e: React.PointerEvent) => {
    const d = drag.current;
    if (!d || whole) return;
    const df = Math.round((e.clientX - d.x0) / CELL);
    if (!df && !d.moved) return;
    d.moved = true;
    const fps = useStore.getState().project!.fps;
    if (d.kind === "move") updateClip(c.id, { start: Math.max(0, d.start + df) }, "move clip", "tl:" + c.id);
    else if (d.kind === "r") updateClip(c.id, { len: Math.max(1, d.len + df) }, "trim", "tr:" + c.id);
    else {
      const ns = Math.max(0, Math.min(d.start + d.len - 1, d.start + df));
      const shift = ns - d.start;
      // trimming the start of a sound or video skips into it, so what stays keeps its place
      const timed = c.src.kind === "asset";
      updateClip(c.id, { start: ns, len: d.len - shift, ...(timed ? { offset: Math.max(0, d.offset + (shift / fps) * (c.speed || 1)) } : {}) }, "trim", "tl-l:" + c.id);
    }
  };
  const up = () => {
    const d = drag.current;
    drag.current = null;
    if (d && !d.moved) { select(c.id); setMode(MODE_OF[track.type] || "draw"); if (!whole) setT(c.start); }
  };
  return (
    <div className={`tl-bar type-${track.type} ${selected ? "on" : ""} ${track.hidden ? "hidden" : ""}`} style={{ left, width }}
      onPointerDown={down("move")} onPointerMove={move} onPointerUp={up} onPointerCancel={() => (drag.current = null)}
      role="button" tabIndex={0} aria-pressed={selected} aria-label={t("tl.clip", { name: clipLabel(track, c, assets, t) || t("track." + track.type) })}
      onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); select(c.id); setMode(MODE_OF[track.type] || "draw"); } }}>
      {!whole && <span className="tl-grip l" onPointerDown={down("l")} onPointerMove={move} onPointerUp={() => (drag.current = null)} aria-hidden />}
      <Icon name={TRACK_ICON[track.type] || "sparkle"} size={16} />
      <span className="tl-bar-label">{clipLabel(track, c, assets, t)}</span>
      {!whole && <span className="tl-grip r" onPointerDown={down("r")} onPointerMove={move} onPointerUp={() => (drag.current = null)} aria-hidden />}
    </div>
  );
}

export function Timeline({ live }: { live?: boolean }) {
  const t = useT();
  const p = useStore((s) => s.project)!;
  const time = useStore((s) => s.t);
  const scroller = useRef<HTMLDivElement>(null);
  const total = duration(p);
  const starts = frameStarts(p.frames);
  const width = (total + (live ? 1 : 0)) * CELL + 16;

  // keep the playhead (or the live cell) in view
  useEffect(() => {
    const el = scroller.current;
    if (!el) return;
    const x = (live ? starts[p.frames.length] : time) * CELL;
    if (x < el.scrollLeft + CELL || x > el.scrollLeft + el.clientWidth - CELL * 2) el.scrollTo({ left: Math.max(0, x - el.clientWidth / 2), behavior: "smooth" });
  }, [time, live, p.frames.length]);

  const keyed = p.tracks.some((tr) => tr.type === "camera" && tr.keyed);
  // the backdrop only matters (and only shows) when the figure is cut out
  const rows = p.tracks.filter((tr) => tr.type !== "camera" && (tr.type !== "background" || keyed) && tr.clips.some((c) => c.src.kind !== "frames")).slice().reverse();
  const onFrame = (i: number) => time >= starts[i] && time < starts[i + 1];
  // Film mode with several cameras: a row per camera; the pictures the film shows are lit, the others dimmed
  const mode = useStore((s) => s.mode);
  const angles = anglesOf(p);
  const tracks = mode === "film" && angles.length > 1;
  const seen = tracks ? p.frames.map((_, i) => cutAt(p, starts[i]).angle) : [];
  const cam = (a: number, i: number) => (tracks ? `cam c${a % 8} ${seen[i] === angles[a].id ? "seen" : "unseen"}` : "");
  return (
    <div className="timeline" ref={scroller} aria-label={t("tl.label")}>
      <div className="tl-inner" style={{ width }}>
        <div className="tl-row tl-camera" role="list">
          {p.frames.map((f, i) => <FrameCell key={f.id} pid={p.id} id={f.id} hold={f.hold} start={starts[i]} on={!live && onFrame(i)} index={i} cls={cam(0, i)} />)}
          {live && <span className="tl-live" style={{ width: CELL - 4 }} aria-label={t("tl.live")}><Icon name="camera" size={20} /></span>}
          {!p.frames.length && !live && <span className="tl-empty">{t("tl.empty")}</span>}
        </div>
        {tracks && angles.slice(1).map((a, n) => (
          <div key={a.id} className="tl-row tl-camera" role="list" aria-label={a.name || t("angles.name", { n: n + 2 })}>
            {p.frames.map((f, i) => { const s = shotOf(p, f, a.id); return <FrameCell key={f.id} pid={p.id} id={s ? idOf(s.file) : undefined} hold={f.hold} start={starts[i]} on={onFrame(i)} index={i} cls={cam(n + 1, i)} label={`${a.name || t("angles.name", { n: n + 2 })} · ${t("tl.frame", { n: i + 1 })}`} />; })}
          </div>
        ))}
        {rows.map((tr) => (
          <div key={tr.id} className="tl-row" aria-label={t("track." + tr.type)}>
            {tr.clips.map((c) => <Bar key={c.id} track={tr} c={c} total={total} />)}
          </div>
        ))}
        {!live && <i className="tl-head" style={{ left: time * CELL + CELL / 2 - 2 }} aria-hidden />}
      </div>
    </div>
  );
}
