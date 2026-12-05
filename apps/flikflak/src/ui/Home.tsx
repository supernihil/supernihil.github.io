// The film list. A new film asks for a name, nothing else.
import { useEffect, useRef, useState } from "react";
import { useT } from "../i18n";
import { createProject, deleteProject, listProjects } from "../storage/projects";
import type { ProjectSummary } from "../storage/db";
import { Btn, Modal, toast } from "./kit";
import { Icon } from "./Icon";
import { useThumb } from "./thumbs";
import { openFilm } from "../App";
import { Settings } from "./Settings";
import { promptInstall, useCanInstall, shouldShowIOSHint, dismissIOSHint } from "../pwa";
import { importProjectZip, exportProjectZip } from "../export/project-file";

function Card({ p, onMenu }: { p: ProjectSummary; onMenu: () => void }) {
  const t = useT();
  const thumb = useThumb(p.thumb);
  return (
    <div className="film-card">
      <button className="film-open" onClick={() => openFilm(p.id)} aria-label={p.name}>
        <span className="film-thumb">{thumb ? <img src={thumb} alt="" /> : <Icon name="film" size={40} />}</span>
        <span className="film-name">{p.name}</span>
        <span className="film-meta">{t("home.frames", { n: p.frames })}</span>
      </button>
      <button className="btn icon-only small tone-ghost film-menu" onClick={onMenu} aria-label={t("home.more", { name: p.name })}><Icon name="dots" /></button>
    </div>
  );
}

export function Home() {
  const t = useT();
  const [list, setList] = useState<ProjectSummary[] | null>(null);
  const [creating, setCreating] = useState(false);
  const [menu, setMenu] = useState<ProjectSummary | null>(null);
  const [settings, setSettings] = useState(false);
  const [iosHint, setIosHint] = useState(shouldShowIOSHint);
  const canInstall = useCanInstall();
  const fileRef = useRef<HTMLInputElement>(null);
  const refresh = () => listProjects().then(setList);
  useEffect(() => { refresh(); }, []);

  return (
    <main className="home">
      <header className="home-bar">
        <h1 className="brand"><span className="brand-mark" aria-hidden>◉</span>FlikFlak</h1>
        <span className="spacer" />
        {canInstall && <Btn icon="install" label={t("install")} onClick={promptInstall} small />}
        <Btn icon="gear" label={t("settings")} iconOnly onClick={() => setSettings(true)} />
      </header>
      <Intro full={!!list && !list.length} />
      {iosHint && (
        <p className="hint">{t("install.ios")} <button className="link" onClick={() => { dismissIOSHint(); setIosHint(false); }}>{t("ok")}</button></p>
      )}
      <section className="films" aria-label={t("home.films")}>
        <button className="film-new" onClick={() => setCreating(true)}>
          <Icon name="plus" size={44} />
          <span>{t("home.new")}</span>
        </button>
        {list?.map((p) => <Card key={p.id} p={p} onMenu={() => setMenu(p)} />)}
      </section>
      {list && <Stand open={!list.length} />}
      <footer className="home-foot">
        <Btn icon="upload" label={t("home.import")} tone="ghost" onClick={() => fileRef.current?.click()} />
        <input ref={fileRef} type="file" accept=".zip,application/zip" hidden onChange={async (e) => {
          const f = e.target.files?.[0];
          e.target.value = "";
          if (!f) return;
          try { const id = await importProjectZip(f); toast(t("home.imported")); refresh(); openFilm(id); }
          catch (err) { console.error(err); toast(t("home.importFailed")); }
        }} />
      </footer>
      {creating && <NewFilm onClose={() => setCreating(false)} />}
      {menu && <FilmMenu p={menu} onClose={() => { setMenu(null); refresh(); }} />}
      {settings && <Settings onClose={() => { setSettings(false); refresh(); }} />}
    </main>
  );
}

/** what FlikFlak is: always a line and three steps; the longer explanation while there are no films yet */
function Intro({ full }: { full: boolean }) {
  const t = useT();
  const steps = [
    { icon: "camera", n: 1 },
    { icon: "hold", n: 2 },
    { icon: "film", n: 3 },
  ];
  return (
    <section className="intro" aria-label={t("intro.title")}>
      <p className="intro-lead"><b>{t("intro.title")}</b> {t("intro.lead")}</p>
      {full && <p className="intro-more">{t("intro.more")}</p>}
      <ol className="intro-steps">
        {steps.map((s) => (
          <li key={s.n}><Icon name={s.icon} size={26} /><span><b>{t(`intro.s${s.n}`)}</b> {t(`intro.s${s.n}t`)}</span></li>
        ))}
      </ol>
      {full && <p className="intro-private"><Icon name="lock" size={16} /> {t("intro.private")}</p>}
    </section>
  );
}

/** How to make a phone stand from cardboard, shown with a film made in FlikFlak. Open on a first visit. */
function Stand({ open }: { open: boolean }) {
  const t = useT();
  const still = typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;
  const base = import.meta.env.BASE_URL;
  return (
    <details className="howto" open={open}>
      <summary><Icon name="camera" size={22} /> <b>{t("stand.title")}</b></summary>
      <div className="howto-body">
        <figure className="howto-film">
          <video src={`${base}howto/stand.mp4`} poster={`${base}howto/stand.jpg`} muted loop playsInline autoPlay={!still} controls={still} preload="metadata" aria-label={t("stand.film")} />
          <figcaption>{t("stand.made")}</figcaption>
        </figure>
        <ol className="howto-steps">
          {[1, 2, 3, 4].map((n) => <li key={n}>{t(`stand.s${n}`)}</li>)}
        </ol>
      </div>
    </details>
  );
}

function NewFilm({ onClose }: { onClose: () => void }) {
  const t = useT();
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  return (
    <Modal title={t("home.new")} onClose={onClose}>
      <form className="name-form" onSubmit={async (e) => {
        e.preventDefault();
        if (busy) return;
        setBusy(true);
        const id = await createProject(name.trim() || t("home.untitled"));
        (document.activeElement as HTMLElement | null)?.blur();
        openFilm(id);
      }}>
        <label className="field"><span>{t("home.name")}</span>
          <input value={name} onChange={(e) => setName(e.target.value)} placeholder={t("home.namePlaceholder")} maxLength={60} enterKeyHint="go" autoComplete="off" />
        </label>
        <Btn type="submit" tone="primary" icon="check" label={t("home.create")} disabled={busy} big />
      </form>
    </Modal>
  );
}

function FilmMenu({ p, onClose }: { p: ProjectSummary; onClose: () => void }) {
  const t = useT();
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  return (
    <Modal title={p.name} onClose={onClose}>
      <div className="menu-list">
        <Btn icon="film" label={t("home.open")} onClick={() => openFilm(p.id)} />
        <Btn icon="download" label={t("home.saveFile")} disabled={busy} onClick={async () => { setBusy(true); try { await exportProjectZip(p.id); } finally { setBusy(false); } }} />
        {!confirm ? <Btn icon="trash" label={t("home.delete")} tone="danger" onClick={() => setConfirm(true)} />
          : <Btn icon="trash" label={t("home.deleteSure")} tone="danger" onClick={async () => { await deleteProject(p.id); onClose(); }} />}
      </div>
    </Modal>
  );
}
