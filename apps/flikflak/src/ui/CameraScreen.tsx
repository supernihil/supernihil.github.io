// This phone as a camera for a film on another device: the live picture with its onion skin, and a shutter that
// asks the director to take the picture on every camera. Joining takes the three words (or a QR code link).
import { useEffect, useRef, useState } from "react";
import { useT } from "../i18n";
import { Camera } from "../capture/camera";
import { camLink, forgetSession, savedSessions, useCamLink, type CamSession } from "../link/camera";
import { parseCode } from "../link/words";
import { Btn } from "./kit";
import { Icon } from "./Icon";
import { goHome } from "../App";

export function CameraScreen({ code }: { code: string }) {
  const t = useT();
  const link = useCamLink();
  const [camera, setCamera] = useState<Camera | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [words, setWords] = useState(code.replace(/[._-]+/g, " "));
  const [saved, setSaved] = useState<CamSession[]>(savedSessions);
  const [busy, setBusy] = useState(false);
  const box = useRef<HTMLDivElement>(null);

  const camRef = useRef<Camera | null>(null);
  camRef.current = camera;
  useEffect(() => () => { camLink.stop(); camLink.attach(null); camRef.current?.stop(); }, []);
  // a link (#/join/kat.sol.bil) on a phone that already allowed the camera: connect at once
  useEffect(() => { if (code && parseCode(code)) navigator.permissions?.query({ name: "camera" as PermissionName }).then((r) => { if (r.state === "granted") join(); }).catch(() => {}); }, []);
  // the screen stays on while this phone is a camera
  useEffect(() => {
    if (!camera || !("wakeLock" in navigator)) return;
    let lock: any = null;
    const take = () => (navigator as any).wakeLock.request("screen").then((l: any) => (lock = l)).catch(() => {});
    take();
    const vis = () => { if (document.visibilityState === "visible") take(); };
    document.addEventListener("visibilitychange", vis);
    return () => { document.removeEventListener("visibilitychange", vis); lock?.release().catch(() => {}); };
  }, [camera]);
  // the live picture goes into the frame on screen
  useEffect(() => {
    if (!camera || !box.current) return;
    const v = camera.video;
    v.className = "cam-live";
    v.removeAttribute("aria-hidden");
    box.current.prepend(v);
    v.play().catch(() => {});
  }, [camera, link.status]);

  async function go(then: () => void) {
    setBusy(true);
    setError(null);
    try {
      let c = camera;
      if (!c) {
        c = new Camera();
        await c.start({ audio: false });
        setCamera(c);
      }
      camLink.attach(c);
      then();
    } catch (e: any) {
      setError(e?.name === "NotAllowedError" ? "denied" : e?.name === "NotFoundError" ? "none" : "failed");
    } finally { setBusy(false); }
  }
  const parsed = parseCode(words);
  const join = () => { if (parsed) go(() => camLink.join(parsed)); };
  const joined = link.status === "on" || link.status === "lost" || (link.status === "connecting" && !!link.film);

  if (!joined) {
    return (
      <main className="camscreen join">
        <header className="home-bar">
          <Btn icon="back" label={t("back")} iconOnly onClick={goHome} />
          <h1 className="studio-title">{t("cam.title")}</h1>
        </header>
        <section className="join-card">
          <Icon name="phone" size={48} />
          <p>{t("cam.sub")}</p>
          <form onSubmit={(e) => { e.preventDefault(); join(); }}>
            <label className="field"><span>{t("cam.code")}</span>
              <input className="text-input pair-input" value={words} onChange={(e) => setWords(e.target.value)} autoCapitalize="none" autoComplete="off" spellCheck={false} placeholder={t("cam.example")} />
            </label>
            <Btn icon="next" label={busy || link.status === "finding" || link.status === "connecting" ? t("cam.status.finding") : t("cam.join")} tone="primary" big type="submit" disabled={!parsed || busy || link.status === "finding" || link.status === "connecting"} />
          </form>
          {link.status !== "off" && link.status !== "finding" && link.status !== "connecting" && <p className="note warn" role="alert">{t("cam.status." + link.status)}</p>}
          {error && <p className="note warn" role="alert">{t("shoot.error." + error)}</p>}
          {saved.length > 0 && (
            <ul className="cam-saved">
              {saved.map((s) => (
                <li key={s.director}>
                  <Btn icon="camera" label={t("cam.resume", { film: s.film })} onClick={() => go(() => camLink.resume(s))} />
                  <Btn icon="trash" iconOnly small tone="ghost" label={t("cam.forget", { film: s.film })} onClick={() => { forgetSession(s.director); setSaved(savedSessions()); }} />
                </li>
              ))}
            </ul>
          )}
          <p className="note small"><Icon name="lock" size={14} /> {t("cam.private")}</p>
        </section>
      </main>
    );
  }

  const onion = link.onion > 0 ? link.recent.slice(-link.onion) : [];
  return (
    <main className="camscreen">
      <header className="studio-bar">
        <Btn icon="back" label={t("back")} iconOnly onClick={() => { camLink.stop(); goHome(); }} />
        <h1 className="studio-title">{link.film}</h1>
        <span className={`cam-chip ${link.status === "on" ? "on" : ""}`} role="status" aria-live="polite">
          {link.status === "on" ? t("cam.status.on", { n: link.index + 1 }) : t("cam.status." + link.status)}
        </span>
      </header>
      <section className="stage">
        <div className="cam-frame" ref={box}>
          {onion.map((u, i) => <img key={u} src={u} alt="" className="cam-onion" style={{ opacity: 0.5 * ((i + 1) / onion.length) }} />)}
          <Flash n={link.shot} />
        </div>
      </section>
      <div className="controls">
        <div className="mode-bar">
          <div className="bar-row shoot-row">
            <span className="bar-note">{link.sending ? t("cam.sending", { n: link.sending }) : t("cam.taken", { n: link.taken })}</span>
            <button className="shutter" onClick={() => camLink.wantShoot()} disabled={link.status !== "on"} aria-label={t("cam.shutter")} title={t("cam.shutter")}>
              <span className="shutter-count">{link.taken}</span>
            </button>
            <Btn icon="close" label={t("cam.leave")} small tone="ghost" onClick={() => { camLink.leave(); setSaved(savedSessions()); }} />
          </div>
        </div>
      </div>
    </main>
  );
}

function Flash({ n }: { n: number }) {
  const [on, setOn] = useState(false);
  useEffect(() => { if (!n) return; setOn(true); const k = setTimeout(() => setOn(false), 120); return () => clearTimeout(k); }, [n]);
  return on ? <i className="cam-flash" aria-hidden /> : null;
}
