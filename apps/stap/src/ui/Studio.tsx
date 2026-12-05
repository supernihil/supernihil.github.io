// The film screen: picture on top, the controls of the current mode under it, the timeline, the mode bar.
// Settings for a mode open in the drawer (between the picture and the timeline), never on top of anything.
import { useEffect, useState } from "react";
import { useT } from "../i18n";
import { close, deleteFrame, load, redo, setMode, setPlaying, setT, undo, useStore, currentFrameIndex, type Mode } from "../state/store";
import { duration } from "../model/resolve";
import { Viewer } from "./Viewer";
import { Timeline } from "./Timeline";
import { Btn, Modal } from "./kit";
import { Icon } from "./Icon";
import { goHome } from "../App";
import { ShootBar, ShootSettings, useShoot } from "./modes/Shoot";
import { FilmBar, FilmSettings, usePlayback } from "./modes/Film";
import { DrawBar, DrawSettings } from "./modes/Draw";
import { BackgroundBar, BackgroundSettings } from "./modes/Background";
import { SoundBar, SoundSettings } from "./modes/Sound";
import { ExportPanel } from "./modes/Export";
import { Keys } from "./Settings";

const MODES: { id: Mode; icon: string }[] = [
  { id: "shoot", icon: "camera" },
  { id: "film", icon: "film" },
  { id: "draw", icon: "bubble" },
  { id: "background", icon: "cut" },
  { id: "sound", icon: "music" },
  { id: "export", icon: "share" },
];

export function Studio({ pid }: { pid: string }) {
  const t = useT();
  const project = useStore((s) => s.project);
  const mode = useStore((s) => s.mode);
  const canUndo = useStore((s) => s.canUndo);
  const canRedo = useStore((s) => s.canRedo);
  const [drawer, setDrawer] = useState(false);
  const [pick, setPick] = useState<((c: string) => void) | null>(null);
  const [keys, setKeys] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    load(pid).catch((e) => setError(String(e?.message || e)));
    return () => { close(); };
  }, [pid]);
  // changing mode closes the drawer and any colour picking
  useEffect(() => { setDrawer(false); setPick(null); }, [mode]);

  const shoot = useShoot(mode === "shoot" && !!project);
  usePlayback();

  // keyboard map
  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement;
      if (el.closest("input, textarea, select, [contenteditable]")) return;
      const s = useStore.getState();
      if (!s.project) return;
      const mod = e.ctrlKey || e.metaKey;
      if (mod && e.key.toLowerCase() === "z") { e.preventDefault(); e.shiftKey ? redo() : undo(); return; }
      if (mod && e.key.toLowerCase() === "y") { e.preventDefault(); redo(); return; }
      if (mod || e.altKey) return;
      if (e.key === "?") { setKeys(true); return; }
      if (/^[1-6]$/.test(e.key)) { setMode(MODES[+e.key - 1].id); return; }
      if (e.key === "ArrowLeft") { e.preventDefault(); setT(s.t - 1); return; }
      if (e.key === "ArrowRight") { e.preventDefault(); setT(s.t + 1); return; }
      if (e.key === "Home") { setT(0); return; }
      if (e.key === "End") { setT(duration(s.project) - 1); return; }
      if (s.mode === "film" && (e.key === " " || e.key === "k")) { if (el.tagName === "BUTTON" && e.key === " ") return; e.preventDefault(); setPlaying(!s.playing); return; }
      if (s.mode === "film" && (e.key === "Delete" || e.key === "Backspace")) { const i = currentFrameIndex(); if (i >= 0) deleteFrame(i); return; }
      if (e.key === "Escape") { setDrawer(false); return; }
    };
    addEventListener("keydown", down);
    return () => removeEventListener("keydown", down);
  }, []);

  if (error) return <main className="studio-error"><p>{t("studio.error")}</p><Btn icon="back" label={t("back")} onClick={goHome} /></main>;
  if (!project) return <main className="studio loading" aria-busy="true"><span className="spinner" /></main>;

  const hasSettings = mode !== "export";
  const Bar = { shoot: () => <ShootBar shoot={shoot} />, film: FilmBar, draw: DrawBar, background: () => <BackgroundBar setPick={setPick} picking={!!pick} />, sound: SoundBar, export: () => null }[mode];
  const Drawer = { shoot: () => <ShootSettings shoot={shoot} />, film: FilmSettings, draw: DrawSettings, background: BackgroundSettings, sound: SoundSettings, export: () => null }[mode];

  return (
    <main className={`studio mode-${mode}`}>
      <header className="studio-bar">
        <Btn icon="back" label={t("back")} iconOnly onClick={goHome} />
        <h1 className="studio-title">{project.name}</h1>
        <Btn icon="undo" label={t("undo")} iconOnly disabled={!canUndo} onClick={undo} />
        <Btn icon="redo" label={t("redo")} iconOnly disabled={!canRedo} onClick={redo} />
      </header>
      <section className="stage">
        <Viewer camera={mode === "shoot" ? shoot.camera : null} pick={pick} />
      </section>
      <div className="controls">
        {mode === "export" ? <ExportPanel /> : (
          <>
            <div className="mode-bar">
              <Bar />
              {hasSettings && <Btn icon="dots" label={t("settings.mode")} iconOnly active={drawer} onClick={() => setDrawer(!drawer)} className="dots" />}
            </div>
            {drawer && <div className="drawer" role="region" aria-label={t("settings.mode")}><Drawer /></div>}
          </>
        )}
      </div>
      {mode !== "export" && <Timeline live={mode === "shoot" && !!shoot.camera} />}
      <nav className="modes" aria-label={t("modes")}>
        {MODES.map((m, i) => (
          <button key={m.id} className={`mode ${mode === m.id ? "on" : ""}`} aria-current={mode === m.id ? "page" : undefined} onClick={() => setMode(m.id)} title={`${t("mode." + m.id)} (${i + 1})`}>
            <Icon name={m.icon} />
            <span>{t("mode." + m.id)}</span>
          </button>
        ))}
      </nav>
      {keys && <Modal title={t("keys.title")} onClose={() => setKeys(false)}><Keys /></Modal>}
    </main>
  );
}
