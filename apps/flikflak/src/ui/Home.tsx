// The home screen: what FlikFlak is and one big button to start, the films, how it works, ideas, and the
// cardboard phone stand. A new film asks for a name, nothing else.
import { useEffect, useRef, useState } from "react";
import { useT } from "../i18n";
import { createProject, deleteProject, listProjects } from "../storage/projects";
import type { ProjectSummary } from "../storage/db";
import { Btn, Modal, toast } from "./kit";
import { Icon } from "./Icon";
import { useThumb } from "./thumbs";
import { HeroArt, IdeaArt, Mark, StepArt, type Idea } from "./art";
import { beCamera, openFilm } from "../App";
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
        <span className="film-meta">{t("home.frames", { n: p.frames })}{p.cams ? <span className="film-cams" title={t("home.cams", { n: p.cams })}><Icon name="camera" size={14} /> {p.cams}<span className="sr-only"> {t("home.cams", { n: p.cams })}</span></span> : null}</span>
      </button>
      <button className="btn icon-only small tone-ghost film-menu" onClick={onMenu} aria-label={t("home.more", { name: p.name })}><Icon name="dots" /></button>
    </div>
  );
}

export function Home() {
  const t = useT();
  const [list, setList] = useState<ProjectSummary[] | null>(null);
  const [creating, setCreating] = useState<string | null>(null);
  const [menu, setMenu] = useState<ProjectSummary | null>(null);
  const [settings, setSettings] = useState(false);
  const [iosHint, setIosHint] = useState(shouldShowIOSHint);
  const canInstall = useCanInstall();
  const fileRef = useRef<HTMLInputElement>(null);
  const refresh = () => listProjects().then(setList);
  useEffect(() => { refresh(); }, []);
  const first = !!list && !list.length;
  const help = () => document.getElementById("how")?.scrollIntoView({ behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth", block: "start" });

  return (
    <main className="home">
      <header className="home-bar">
        <h1 className="brand"><Mark /> FlikFlak</h1>
        <span className="spacer" />
        {canInstall && <Btn icon="install" label={t("install")} onClick={promptInstall} small />}
        <Btn icon="help" label={t("help")} small tone="ghost" onClick={help} className="help-btn" />
        <Btn icon="gear" label={t("settings")} iconOnly onClick={() => setSettings(true)} />
      </header>
      <section className={`hero ${first ? "" : "back"}`} aria-labelledby="hero-title">
        <div className="hero-text">
          <h2 id="hero-title">{t("hero.title")}</h2>
          <p className="hero-sub">{t("hero.sub")}</p>
          {first && <p className="hero-explain">{t("hero.explain")}</p>}
          <Btn icon="plus" label={t(first ? "hero.cta" : "hero.ctaAgain")} tone="primary" big className="cta" onClick={() => setCreating("")} />
          <p className="hero-safe"><Icon name="lock" size={16} /> {t("hero.safe")}</p>
        </div>
        <div className="hero-pic"><HeroArt /></div>
      </section>
      {iosHint && (
        <p className="hint">{t("install.ios")} <button className="link" onClick={() => { dismissIOSHint(); setIosHint(false); }}>{t("ok")}</button></p>
      )}
      {!!list?.length && (
        <section className="films-sec" aria-labelledby="films-title">
          <h2 id="films-title" className="sec-title">{t("home.films")}</h2>
          <div className="films">
            <button className="film-new" onClick={() => setCreating("")}>
              <Icon name="plus" size={44} />
              <span>{t("home.new")}</span>
            </button>
            {list.map((p) => <Card key={p.id} p={p} onMenu={() => setMenu(p)} />)}
          </div>
        </section>
      )}
      <section className="be-cam" aria-labelledby="be-cam-title">
        <Icon name="phone" size={40} />
        <div>
          <h2 id="be-cam-title">{t("cam.homeTitle")}</h2>
          <p>{t("cam.homeText")}</p>
        </div>
        <Btn icon="camera" label={t("cam.title")} onClick={beCamera} />
      </section>
      <How />
      <Ideas onPick={(name) => setCreating(name)} />
      {list && <Stand open={false} />}
      <footer className="home-foot">
        <Btn icon="upload" label={t("home.import")} tone="ghost" onClick={() => fileRef.current?.click()} />
        <input ref={fileRef} type="file" accept=".zip,application/zip" hidden onChange={async (e) => {
          const f = e.target.files?.[0];
          e.target.value = "";
          if (!f) return;
          try { const id = await importProjectZip(f); toast(t("home.imported")); refresh(); openFilm(id); }
          catch (err) { console.error(err); toast(t("home.importFailed")); }
        }} />
        <p className="foot-line"><b>FlikFlak</b> · {t("intro.private")}</p>
      </footer>
      {creating !== null && <NewFilm initial={creating} onClose={() => setCreating(null)} />}
      {menu && <FilmMenu p={menu} onClose={() => { setMenu(null); refresh(); }} />}
      {settings && <Settings onClose={() => { setSettings(false); refresh(); }} />}
    </main>
  );
}

/** three steps, each with a picture */
function How() {
  const t = useT();
  return (
    <section className="how" id="how" aria-labelledby="how-title">
      <h2 id="how-title" className="sec-title">{t("how.title")}</h2>
      <ol className="how-steps">
        {([1, 2, 3] as const).map((n) => (
          <li key={n}>
            <StepArt n={n} />
            <span className="how-n" aria-hidden>{n}</span>
            <p>{t(`how.s${n}`)}</p>
          </li>
        ))}
      </ol>
      <p className="how-tip"><Icon name="clap" size={18} /> {t("how.tip")}</p>
    </section>
  );
}

const IDEAS: Idea[] = ["lego", "clay", "paper", "toys"];
/** ideas to start from: a card starts a new film with its name filled in */
function Ideas({ onPick }: { onPick: (name: string) => void }) {
  const t = useT();
  return (
    <section className="ideas" aria-labelledby="ideas-title">
      <h2 id="ideas-title" className="sec-title">{t("ideas.title")}</h2>
      <div className="idea-grid">
        {IDEAS.map((id) => (
          <button key={id} className={`idea idea-${id}`} onClick={() => onPick(t(`idea.${id}`))}>
            <IdeaArt idea={id} />
            <b>{t(`idea.${id}`)}</b>
            <span>{t(`idea.${id}.t`)}</span>
          </button>
        ))}
      </div>
    </section>
  );
}

/** How to make a phone stand from cardboard, shown with a film made in FlikFlak: a small DIY project of its own */
function Stand({ open }: { open: boolean }) {
  const t = useT();
  const still = typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;
  const base = import.meta.env.BASE_URL;
  return (
    <section className="diy" aria-labelledby="diy-title">
      <div className="diy-head">
        <span className="diy-tag">{t("stand.tag")}</span>
        <h2 id="diy-title" className="sec-title">{t("stand.title")}</h2>
        <p className="diy-sub">{t("stand.sub")}</p>
      </div>
      <details className="howto" open={open}>
        <summary><Icon name="camera" size={22} /> <b>{t("stand.show")}</b></summary>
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
    </section>
  );
}

function NewFilm({ initial, onClose }: { initial: string; onClose: () => void }) {
  const t = useT();
  const [name, setName] = useState(initial);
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
