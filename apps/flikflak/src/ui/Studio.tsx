// The film screen: picture on top, the controls of the current mode under it, the timeline, the mode bar.
// Settings for a mode open in the drawer (between the picture and the timeline), never on top of anything.
import { useEffect, useState } from "react";
import { useT } from "../i18n";
import { close, deleteFrame, load, redo, setMode, setPlaying, setT, undo, useStore, currentFrameIndex, type Mode } from "../state/store";
import { anglesOf, duration } from "../model/resolve";
import { AngleTiles, TileCaption, focusAngle, stageLayout, useAngleView } from "./AngleTiles";
import { Viewer } from "./Viewer";
import { Timeline } from "./Timeline";
import { Btn, Modal } from "./kit";
import { Icon } from "./Icon";
import { goHome } from "../App";
import { CameraCard, ShootBar, ShootSettings, useShoot } from "./modes/Shoot";
import { FilmBar, FilmSettings, usePlayback } from "./modes/Film";
import { DrawBar, DrawSettings } from "./modes/Draw";
import { BackgroundBar, BackgroundSettings } from "./modes/Background";
import { SoundBar, SoundSettings } from "./modes/Sound";
import { ExportPanel } from "./modes/Export";
import { Keys } from "./Settings";
import { Voice, voiceSupported, type VoiceCommand, type VoiceStatus, type Privacy } from "../capture/voice";
import { currentLanguage } from "../i18n";
import { director, directorShoots } from "../link/director";

const voice = new Voice();

/** voice commands, while the studio is open and the mic button is on */
function useVoice(shoot: ReturnType<typeof useShoot>) {
  const [status, setStatus] = useState<VoiceStatus>("off");
  const [heard, setHeard] = useState<{ text: string; cmd: VoiceCommand; n: number } | null>(null);
  const [privacy, setPrivacy] = useState<Privacy>("unknown");
  const ref = useState(() => ({ shoot }))[0];
  ref.shoot = shoot;
  useEffect(() => {
    voice.onStatus = (s) => { setStatus(s); setPrivacy(voice.privacy); };
    voice.onCommand = (cmd, text) => {
      setHeard((h) => ({ text, cmd, n: (h?.n || 0) + 1 }));
      const s = useStore.getState();
      if (!s.project) return;
      if (cmd === "shoot") { if (s.mode === "shoot" && ref.shoot.camera) ref.shoot.shoot(); else setMode("shoot"); }
      else if (cmd === "undo") undo();
      else if (cmd === "delete") { const i = s.mode === "shoot" ? s.project.frames.length - 1 : currentFrameIndex(); if (i >= 0) deleteFrame(i); }
      else if (cmd === "play") { if (s.mode !== "film") setMode("film"); setT(0); setPlaying(true); }
      else if (cmd === "stop") setPlaying(false);
    };
    return () => { voice.stop(); voice.onStatus = undefined; voice.onCommand = undefined; };
  }, []);
  // the heard word fades after a moment
  useEffect(() => { if (!heard) return; const k = setTimeout(() => setHeard(null), 1600); return () => clearTimeout(k); }, [heard?.n]);
  const toggle = () => { if (status === "off" || status === "denied" || status === "error" || status === "unsupported") voice.start(currentLanguage() === "da" ? "da-DK" : "en-GB"); else voice.stop(); };
  return { status, heard, privacy, toggle };
}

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
  // "connect a phone" opens the drawer, where the code is
  useEffect(() => { const on = () => setDrawer(true); addEventListener("flikflak:drawer", on); return () => removeEventListener("flikflak:drawer", on); }, []);
  // changing mode closes the drawer and any colour picking
  useEffect(() => { setDrawer(false); setPick(null); }, [mode]);

  const shoot = useShoot(mode === "shoot" && !!project);
  // a film with paired cameras is online while it is open, so its cameras find it again
  const multicam = useStore((s) => !!s.project?.multicam);
  useEffect(() => { if (multicam) director.start(pid); }, [multicam, pid]);
  useEffect(() => () => director.stop(), [pid]);
  const onion = useStore((s) => s.prefs.onion);
  useEffect(() => { director.setOnion(onion); }, [onion]);
  const own = useStore((s) => (s.project ? directorShoots(s.project) : true));
  const view = useAngleView();
  usePlayback();
  const v = useVoice(shoot);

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
  // more than one camera while shooting: every angle on the stage
  const angles = anglesOf(project);
  const multi = mode === "shoot" && angles.length > 1;
  const first = angles[0].id;
  const mainFocused = view.layout === "grid" || !view.focus || view.focus === first || !angles.some((a) => a.id === view.focus);
  const lay = stageLayout(view.layout, angles.length);
  const mainName = angles[0].name || t("angles.name", { n: 1 });
  // shooting without a camera yet: the picture area asks for the camera instead of showing an empty frame
  const camCard = mode === "shoot" && !shoot.camera && own;
  // elements, not components made here: a component made on every render would be mounted afresh each time
  const bar = { shoot: <ShootBar shoot={shoot} />, film: <FilmBar />, draw: <DrawBar />, background: <BackgroundBar setPick={setPick} picking={!!pick} />, sound: <SoundBar />, export: null }[mode];
  const drawerBody = { shoot: <ShootSettings shoot={shoot} />, film: <FilmSettings />, draw: <DrawSettings />, background: <BackgroundSettings />, sound: <SoundSettings />, export: null }[mode];

  return (
    <main className={`studio mode-${mode}`}>
      <header className={`studio-bar ${v.status !== "off" ? "voice-on" : ""}`}>
        <Btn icon="back" label={t("back")} iconOnly onClick={goHome} />
        <h1 className="studio-title">{project.name}</h1>
        {v.status !== "off" && (
          <span className={`voice-chip ${v.heard ? "heard" : ""}`} role="status" aria-live="polite">
            {v.heard ? `“${v.heard.text}”` : v.status === "listening" ? t(v.privacy === "device" ? "voice.onDevice" : "voice.online") : t("voice." + v.status)}
          </span>
        )}
        {voiceSupported() && <Btn icon="mic" label={t(v.status === "off" ? "voice.start" : "voice.stop")} iconOnly active={v.status === "listening" || v.status === "starting"} onClick={v.toggle} className={v.status === "listening" ? "listening" : ""} />}
        <Btn icon="undo" label={t("undo")} iconOnly disabled={!canUndo} onClick={undo} />
        <Btn icon="redo" label={t("redo")} iconOnly disabled={!canRedo} onClick={redo} />
      </header>
      <section className={`stage ${camCard ? "cam-off" : ""} ${multi ? lay.className : ""}`} style={multi ? lay.style : undefined}>
        <div className={`tile main ${multi && mainFocused ? "focused" : ""}`} onClickCapture={multi && !mainFocused ? (e) => { e.stopPropagation(); focusAngle(first); } : undefined}>
          <Viewer camera={mode === "shoot" ? shoot.camera : null} pick={pick} />
          {camCard && <CameraCard shoot={shoot} />}
          {multi && <TileCaption name={mainName} state={null} />}
        </div>
        {multi && <AngleTiles shoot={shoot} />}
      </section>
      <div className="controls">
        {mode === "export" ? <ExportPanel /> : (
          <>
            <div className="mode-bar">
              {bar}
              {hasSettings && <Btn icon="dots" label={t("settings.mode")} iconOnly active={drawer} onClick={() => setDrawer(!drawer)} className="dots" />}
            </div>
            {drawer && <div className="drawer" role="region" aria-label={t("settings.mode")}>{drawerBody}</div>}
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
