// The director's view of every camera while shooting: this device's picture (the viewer) and a tile per other
// angle, all the same size (grid) or one big with the others small under it (focus). A paired camera's tile shows
// its small live picture with the last stored picture as onion skin, and whether this frame's picture has arrived.
import { useEffect, useRef } from "react";
import { create } from "zustand";
import { useT } from "../i18n";
import { useStore } from "../state/store";
import { anglesOf, shotOf } from "../model/resolve";
import { P, idOf } from "../storage/storage";
import { useDirector } from "../link/director";
import { useThumb } from "./thumbs";
import type { ShootApi } from "./modes/Shoot";
import type { Angle } from "../model/types";

export const useAngleView = create<{ layout: "grid" | "focus"; focus: string | null }>(() => ({ layout: "focus", focus: null }));
export const focusAngle = (id: string) => useAngleView.setState({ focus: id, layout: "focus" });
export const toggleAngleLayout = () => useAngleView.setState((s) => ({ layout: s.layout === "grid" ? "focus" : "grid" }));

/** the stage's class and columns for n angles */
export function stageLayout(layout: "grid" | "focus", n: number) {
  return { className: `multi ${layout}`, style: { "--cols": layout === "grid" ? Math.ceil(Math.sqrt(n)) : Math.max(1, n - 1) } as React.CSSProperties };
}

export function AngleTiles({ shoot }: { shoot: ShootApi }) {
  const project = useStore((s) => s.project)!;
  const list = anglesOf(project).slice(1);
  return <>{list.map((a, i) => <Tile key={a.id} angle={a} n={i + 2} shoot={shoot} />)}</>;
}

/** caption under a tile: its name and how its picture of the latest frame is doing */
export function TileCaption({ name, state }: { name: string; state?: "ok" | "wait" | "off" | null }) {
  const t = useT();
  return (
    <span className="tile-cap">
      <b>{name}</b>
      {state === "ok" && <i className="tile-ok" aria-label={t("angles.got")} title={t("angles.got")}>✓</i>}
      {state === "wait" && <i className="tile-wait" aria-label={t("angles.waiting")} title={t("angles.waiting")}>…</i>}
      {state === "off" && <i className="tile-off">{t("link.away")}</i>}
    </span>
  );
}

function Tile({ angle, n, shoot }: { angle: Angle; n: number; shoot: ShootApi }) {
  const t = useT();
  const project = useStore((s) => s.project)!;
  const prefs = useStore((s) => s.prefs);
  const view = useAngleView();
  const cam = useDirector((s) => s.cams.find((c) => c.angle === angle.id));
  const last = project.frames[project.frames.length - 1];
  const shot = last && shotOf(project, last, angle.id);
  const onion = useThumb(shot && prefs.onion > 0 ? P.proxy(project.id, idOf(shot.file)) : undefined);
  const box = useRef<HTMLDivElement>(null);
  const local = angle.from.kind === "here" ? shoot.extra.get(angle.id) : undefined;
  // a camera on this device: its own video goes into the tile
  useEffect(() => {
    const host = box.current;
    if (!local || !host) return;
    const v = local.video;
    v.className = "tile-pic";
    v.removeAttribute("aria-hidden");
    host.prepend(v);
    v.play().catch(() => {});
    return () => { if (v.parentElement === host) local.park(); };
  }, [local]);
  const name = angle.name || t("angles.name", { n });
  const state = cam && !cam.online ? "off" : shot ? "ok" : last && (cam?.waiting || 0) > 0 ? "wait" : null;
  const focused = view.layout === "focus" && view.focus === angle.id;
  return (
    <button className={`tile ${focused ? "focused" : ""}`} onClick={() => focusAngle(angle.id)} aria-pressed={focused} aria-label={t("angles.show", { name })}>
      <span className="tile-box" ref={box} style={{ "--ar": project.width / project.height } as React.CSSProperties}>
        {!local && cam?.peek && <img className="tile-pic" src={cam.peek} alt="" />}
        {!local && !cam?.peek && <span className="tile-empty">{t(cam ? "link.away" : "angles.off")}</span>}
        {onion && <img className="tile-onion" src={onion} alt="" style={{ opacity: prefs.onionOpacity * 0.8 }} />}
      </span>
      <TileCaption name={name} state={state} />
    </button>
  );
}
