import { useCallback, useEffect, useRef, useState } from "react";
import { releaseAssets } from "./assets";
import { loadBook, touchBook } from "./db";
import { Editor } from "./editor/Editor";
import { BookStore } from "./editor/store";
import { ExportModal } from "./Export";
import { buildChapbook, canSaveInPlace, saveToFile } from "./fileio";
import { currentLanguage, LANGUAGES, setLanguage, useT } from "./i18n";
import { closeAll, memState, refreshQuota, releaseVisible, setOpenBookBytes, useMemory } from "./memory";
import { dismissIOSHint, promptInstall, reloadIfUpdated, shouldShowIOSHint, useCanInstall } from "./pwa";
import { Reader } from "./Reader";
import { Shelf } from "./shelf/Shelf";
import type { BookDoc } from "./types";
import { Backdrop } from "./ui/Backdrop";
import { Icon } from "./ui/Icon";
import { Btn, Field, Modal, Row, Toast } from "./ui/kit";
import { download, fmtBytes } from "./util";

type View = { kind: "shelf" } | { kind: "edit" } | { kind: "read"; doc: BookDoc; page?: string; back: "shelf" | "edit" };

export function App() {
  const t = useT();
  const [view, setView] = useState<View>({ kind: "shelf" });
  const [store, setStore] = useState<BookStore | null>(null);
  const [exportFor, setExportFor] = useState<string | null>(null);
  const [settings, setSettings] = useState(false);
  const [about, setAbout] = useState(false);
  const [high, setHigh] = useState<null | { then: () => void }>(null);
  const [toastText, setToastText] = useState<string | null>(null);
  const [iosHint, setIosHint] = useState(shouldShowIOSHint);
  const [shelfKey, setShelfKey] = useState(0);
  const toastTimer = useRef<number>();
  const mem = useMemory();
  const canInstall = useCanInstall();

  const toast = useCallback((s: string) => {
    setToastText(s);
    clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToastText(null), 3800);
  }, []);

  useEffect(() => { refreshQuota(); }, [view.kind]);

  // a newer Chapbook arrived while this tab was open: switch to it the moment we are on the shelf
  useEffect(() => {
    if (view.kind !== "shelf") return;
    reloadIfUpdated();
    const f = () => reloadIfUpdated();
    const id = setInterval(f, 3000);
    return () => clearInterval(id);
  }, [view.kind]);

  // release decoded media when the app is hidden; it comes back on its own when shown again
  useEffect(() => {
    const vis = () => {
      if (document.visibilityState === "hidden") { store?.flush(); releaseAssets(); releaseVisible(); }
    };
    const unload = (e: BeforeUnloadEvent) => { if (store?.busy) { store.flush(); e.preventDefault(); e.returnValue = ""; } };
    document.addEventListener("visibilitychange", vis);
    addEventListener("beforeunload", unload);
    return () => { document.removeEventListener("visibilitychange", vis); removeEventListener("beforeunload", unload); };
  }, [store]);

  // any navigation passes through here: when memory is HIGH, ask first
  const nav = useCallback((go: () => void) => {
    if (memState() === "high" && store) setHigh({ then: go });
    else go();
  }, [store]);

  async function open(id: string) {
    if (store) await closeBook();
    const doc = await loadBook(id);
    if (!doc) { toast(t("import.broken")); return; }
    await touchBook(id, { lastOpenedAt: Date.now() });
    const s = new BookStore(doc);
    s.onBytes = setOpenBookBytes;
    setOpenBookBytes(doc.book.bytes);
    setStore(s);
    setView({ kind: "edit" });
  }

  async function closeBook() {
    if (store) await store.flush();
    releaseAssets();
    closeAll();
    setStore(null);
    setView({ kind: "shelf" });
    setShelfKey((k) => k + 1);
  }

  async function read(id: string) {
    const doc = await loadBook(id);
    if (doc) setView({ kind: "read", doc, back: "shelf" });
  }

  async function exportAndClose() {
    if (!store) return;
    await store.flush();
    try {
      if (canSaveInPlace()) { const r = await saveToFile(store.doc.book.id); if (r === "cancelled") return; }
      else { const { blob, name } = await buildChapbook(store.doc.book.id); download(blob, name); }
    } catch { toast(t("export.failed")); return; }
    setHigh(null);
    await closeBook();
    toast(t("memory.closed"));
  }

  const meter = (
    <button className={`mem mem-${mem.state}`} onClick={() => setSettings(true)} aria-label={t("memory.meter", { used: fmtBytes(mem.used), budget: fmtBytes(mem.budget) })} title={t("memory.meter", { used: fmtBytes(mem.used), budget: fmtBytes(mem.budget) })}>
      <span className="mem-bar"><i style={{ width: `${Math.min(100, (mem.used / mem.budget) * 100)}%` }} /></span>
      <span className="mem-label">{t(`memory.${mem.state}`)}</span>
    </button>
  );

  return (
    <div className={`app view-${view.kind}`}>
      <Backdrop dim={view.kind !== "shelf"} />
      {view.kind === "shelf" && (
        <header className="appbar">
          <div className="brand"><span className="brand-mark" aria-hidden>📖</span> Chapbook</div>
          <div className="spacer" />
          {meter}
          {canInstall && <Btn icon="install" label={t("install")} tone="green" small onClick={promptInstall} />}
          <Btn icon="gear" label={t("settings")} iconOnly onClick={() => setSettings(true)} />
          <Btn icon="info" label={t("about.title")} iconOnly onClick={() => setAbout(true)} />
        </header>
      )}
      {view.kind !== "shelf" && <div className="floating-meter">{meter}</div>}

      {mem.state === "near" && store && (
        <div className="banner amber" role="status"><Icon name="memory" /> <span>{t("memory.nearText")}</span>
          <Btn small label={t("book.export")} onClick={() => setExportFor(store.doc.book.id)} />
        </div>
      )}

      {view.kind === "shelf" && <Shelf key={shelfKey} onOpen={open} onRead={read} onExport={setExportFor} toast={toast} />}
      {view.kind === "edit" && store && (
        <Editor store={store} toast={toast} onNav={nav} onClose={closeBook}
          onRead={async (page) => { await store.flush(); setView({ kind: "read", doc: store.doc, page, back: "edit" }); }}
          onExport={() => setExportFor(store.doc.book.id)} />
      )}
      {view.kind === "read" && <Reader doc={view.doc} startPage={view.page} onClose={() => setView(view.back === "edit" && store ? { kind: "edit" } : { kind: "shelf" })} />}

      {exportFor && <ExportModal bookId={exportFor} onClose={() => setExportFor(null)} toast={toast} flush={store && store.doc.book.id === exportFor ? () => store.flush() : undefined} />}
      {high && store && <HighModal title={store.doc.book.title} onExport={exportAndClose} onClose={async () => { setHigh(null); await closeBook(); }} onLater={() => { const g = high.then; setHigh(null); g(); }} />}
      {settings && <Settings onClose={() => setSettings(false)} mem={mem} />}
      {about && <About onClose={() => setAbout(false)} />}
      {iosHint && view.kind === "shelf" && (
        <div className="banner ios" role="note">
          <span>{t("ios.hint")}</span>
          <Btn small label={t("ok")} onClick={() => { dismissIOSHint(); setIosHint(false); }} />
        </div>
      )}
      <Toast text={toastText} />
    </div>
  );
}

function HighModal({ title, onExport, onClose, onLater }: { title: string; onExport: () => void; onClose: () => void; onLater: () => void }) {
  const t = useT();
  const [confirm, setConfirm] = useState(false);
  return (
    <Modal title={t("memory.highTitle")} onClose={onLater}>
      <p>{t("memory.highText")}</p>
      <div className="high-book">
        <b>📕 {title || t("book.untitled")}</b>
        <Btn icon="save" label={t("memory.exportClose")} tone="blue" onClick={onExport} />
      </div>
      {!confirm
        ? <Row><Btn label={t("memory.closeNoExport")} onClick={() => setConfirm(true)} /><Btn label={t("memory.notNow")} tone="ghost" onClick={onLater} /></Row>
        : <div className="confirm"><p>{t("memory.closeConfirm")}</p><Row><Btn label={t("cancel")} onClick={() => setConfirm(false)} /><Btn label={t("memory.closeYes")} tone="red" onClick={onClose} /></Row></div>}
    </Modal>
  );
}

function Settings({ onClose, mem }: { onClose: () => void; mem: ReturnType<typeof useMemory> }) {
  const t = useT();
  const [theme, setTheme] = useState(() => { try { return localStorage.getItem("chapbook.theme") || "auto"; } catch { return "auto"; } });
  const [dys, setDys] = useState(() => document.documentElement.classList.contains("dyslexic"));
  const applyTheme = (v: string) => { setTheme(v); try { localStorage.setItem("chapbook.theme", v); } catch {} document.documentElement.dataset.theme = v; };
  const applyDys = (v: boolean) => { setDys(v); try { localStorage.setItem("chapbook.dyslexic", v ? "1" : ""); } catch {} document.documentElement.classList.toggle("dyslexic", v); };
  return (
    <Modal title={t("settings")} onClose={onClose} actions={<Btn icon="check" label={t("done")} tone="green" onClick={onClose} />}>
      <Field label={t("settings.language")}>
        <select value={currentLanguage()} onChange={(e) => setLanguage(e.target.value)}>
          {LANGUAGES.map((l) => <option key={l.code} value={l.code}>{l.name}</option>)}
        </select>
      </Field>
      <h4>{t("settings.theme")}</h4>
      <Row>
        {(["auto", "light", "dark"] as const).map((v) => <Btn key={v} small label={t(`theme.${v}`)} active={theme === v} onClick={() => applyTheme(v)} />)}
      </Row>
      <h4>{t("settings.reading")}</h4>
      <Row><Btn label={t("settings.dyslexic")} active={dys} onClick={() => applyDys(!dys)} className="dys-toggle" /></Row>
      <h4>{t("memory.title")}</h4>
      <p className="hint">{t("memory.explain", { used: fmtBytes(mem.used), budget: fmtBytes(mem.budget) })}</p>
      {mem.quota && <p className="hint">{t("memory.storage", { usage: fmtBytes(mem.quota.usage), quota: fmtBytes(mem.quota.quota) })}</p>}
    </Modal>
  );
}

function About({ onClose }: { onClose: () => void }) {
  const t = useT();
  return (
    <Modal title={t("about.title")} onClose={onClose} actions={<Btn icon="check" label={t("ok")} tone="green" onClick={onClose} />}>
      <p className="about-lede">{t("about.lede")}</p>
      <p className="credit">🐋🐻 {t("about.credit")}</p>
      <ul className="about-list">
        <li>{t("about.private")}</li>
        <li>{t("about.offline")}</li>
        <li>{t("about.files")}</li>
      </ul>
      <p className="hint">Chapbook · <a href="https://supernihil.party/tools" target="_blank" rel="noopener">supernihil.party</a></p>
    </Modal>
  );
}
