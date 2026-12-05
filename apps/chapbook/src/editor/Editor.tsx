import { useEffect, useMemo, useRef, useState } from "react";
import { cachedAssetMeta, importImage, MemoryError, rememberAsset, TooLargeError } from "../assets";
import { importAudio, startRecording, type Recording } from "../audio";
import { useT, LANGUAGES } from "../i18n";
import { onVoicesChanged, pageText, speak, speechSupported, stopSpeaking, voicesFor } from "../narration";
import { setVisibleDecoded } from "../memory";
import type { Block, Page, ShapeKind } from "../types";
import { PAGE_SIZE } from "../types";
import { Icon } from "../ui/Icon";
import { Btn, Field, Modal, Row } from "../ui/kit";
import { fmtBytes, primeKeyboard, uid } from "../util";
import { Canvas, type Tool } from "./Canvas";
import { addBlock, deleteBlocks, duplicateBlocks, expandGroups, topZ } from "./ops";
import { StaticPage } from "./PageView";
import { PageSheet, PanelSheet, ShapeSheet } from "./sheets";
import { BlockSettings, PenSettings, settingsFor } from "./ToolSettings";
import { useStore, type BookStore } from "./store";
import { newPage, type Kind } from "../templates";
import { panelRect } from "../comic";

type Panel = null | "page" | "pen" | "shapes" | "sound";

export function Editor({ store, onClose, onRead, onExport, onNav, toast }: {
  store: BookStore; onClose: () => void; onRead: (pageId: string) => void; onExport: () => void; onNav: (go: () => void) => void; toast: (s: string) => void;
}) {
  const t = useT();
  const doc = useStore(store, (s) => s.doc);
  const save = useStore(store, (s) => s.save);
  const { book } = doc;
  const { w: W, h: H } = PAGE_SIZE[book.aspect];
  const pages = useMemo(() => [...doc.pages].sort((a, b) => a.index - b.index), [doc.pages]);
  const [pageId, setPageId] = useState(pages[1]?.id ?? pages[0].id);
  const page = pages.find((p) => p.id === pageId) ?? pages[0];
  const blocks = useMemo(() => doc.blocks.filter((b) => b.pageId === page.id), [doc.blocks, page.id]);
  const [selection, setSelection] = useState<string[]>([]);
  const [editing, setEditing] = useState<string | null>(null);
  const [panel, setPanel] = useState<string | null>(null);
  const [tool, setTool] = useState<Tool>("select");
  const [sheet, setSheet] = useState<Panel>(null);
  // picking another tool or sheet ends typing: a page left in typing mode hands finger moves to the
  // browser (for the text cursor), which turned every pen stroke into a dot
  useEffect(() => {
    if (editing && (tool !== "select" || sheet)) { setEditing(null); (document.activeElement as HTMLElement | null)?.blur?.(); }
  }, [tool, sheet]);
  // the style sheet for what's selected opens only when asked for (the Style button), never by itself
  const [styling, setStyling] = useState(false);
  const [penColor, setPenColor] = useState("#1d1b2f");
  const [penSize, setPenSize] = useState(10);
  const [penDashed, setPenDashed] = useState(false);
  const [multi, setMulti] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [narrate, setNarrate] = useState(false);
  const [bookInfo, setBookInfo] = useState(false);
  const fileImg = useRef<HTMLInputElement>(null), fileAudio = useRef<HTMLInputElement>(null);
  const imgTarget = useRef<{ mode: "new" | "replace" | "bg"; id?: string }>({ mode: "new" });

  // selection that no longer exists is dropped
  useEffect(() => { setSelection((s) => s.filter((id) => doc.blocks.some((b) => b.id === id))); }, [doc.blocks]);
  useEffect(() => { setSelection([]); setEditing(null); setPanel(null); }, [page.id]);

  // memory floor for the visible page's decoded bitmaps
  useEffect(() => {
    let px = 0;
    for (const b of blocks) if (b.type === "image" && b.contentJson.assetId) { const m = cachedAssetMeta(b.contentJson.assetId); px += m ? m.w * m.h : 1600 * 1200; }
    if (page.background.type === "image") px += 1600 * 1200;
    setVisibleDecoded(px * 4);
  }, [blocks, page.background]);

  // keyboard (desktop)
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      const typing = (e.target as HTMLElement).closest("input, textarea, [contenteditable]");
      const mod = e.ctrlKey || e.metaKey;
      if (mod && e.key.toLowerCase() === "z") { if (typing && !editing) return; e.preventDefault(); e.shiftKey ? store.redo() : store.undo(); return; }
      if (mod && e.key.toLowerCase() === "y") { e.preventDefault(); store.redo(); return; }
      if (typing) { if (e.key === "Escape") setEditing(null); return; }
      if ((e.key === "Delete" || e.key === "Backspace") && selection.length) { e.preventDefault(); deleteBlocks(store, selection); setSelection([]); }
      if (mod && e.key.toLowerCase() === "d" && selection.length) { e.preventDefault(); setSelection(duplicateBlocks(store, selection)); }
      if (e.key === "Escape") { setSelection([]); setSheet(null); setTool("select"); }
      const nudge = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
      if (nudge && selection.length) { e.preventDefault(); const k = e.shiftKey ? 10 : 1; store.setBlocks(selection, (b) => (b.styleJson.locked ? {} : { x: b.x + nudge[0] * k, y: b.y + nudge[1] * k }), "nudge"); }
    };
    addEventListener("keydown", key);
    return () => removeEventListener("keydown", key);
  }, [selection, editing, store]);

  const go = (id: string) => onNav(() => { setPageId(id); setSheet(null); setTool("select"); });
  const select = (ids: string[]) => { setSelection(ids); setStyling(false); if (ids.length) { setSheet(null); if (tool !== "select") setTool("select"); } };

  // ---- inserting -----------------------------------------------------------------------------
  // new things land in the middle of the page, or on a comic page in the chosen box (else the emptiest one)
  const center = () => {
    const jitter = () => (Math.random() - 0.5) * 40;
    const grid = page.layout === "comic" ? page.panelGrid || [] : [];
    if (!grid.length) return { x: W / 2 + jitter(), y: H / 2 + jitter() };
    const count = (id: string) => blocks.filter((b) => b.panelId === id).length;
    const target = grid.find((g) => g.id === panel) || [...grid].sort((a, b) => count(a.id) - count(b.id))[0];
    const r = panelRect(target, W, H, page.gutter);
    return { x: r.x + r.w / 2 + jitter() / 4, y: r.y + r.h / 2 + jitter() / 4 };
  };
  const addText = (sfx = false) => {
    primeKeyboard();   // writing comes first: open the keyboard right away, styling can wait
    const id = addBlock(store, page.id, "text", { at: center(), sfx, text: sfx ? t("text.sfxSample") : "" });
    select([id]); setEditing(id);
  };
  const addShape = (k: ShapeKind) => {
    const bubble = k === "speech" || k === "thought";
    if (bubble) primeKeyboard();   // bubbles are for words: start writing in them straight away
    const id = addBlock(store, page.id, "shape", { shape: k, at: center() }); select([id]); setSheet(null);
    if (bubble) setEditing(id);
  };

  async function onImageFile(f: File | undefined) {
    if (!f) return;
    const target = imgTarget.current;
    setBusy(t("image.optimising"));
    const tryOnce = () => importImage(f, book.id);
    try {
      let res;
      try { res = await tryOnce(); }
      catch (e) { if (e instanceof MemoryError) { toast(t("memory.retry")); res = await tryOnce(); } else throw e; }
      rememberAsset(res.asset);
      if (target.mode === "bg") store.setPage(page.id, () => ({ background: { type: "image", assetId: res.asset.id, fit: "cover" } }));
      else if (target.mode === "replace" && target.id) store.setBlocks([target.id], (b) => ({ contentJson: { ...b.contentJson, assetId: res.asset.id, crop: undefined } }));
      else {
        const k = Math.min((W * 0.6) / res.asset.w, (H * 0.6) / res.asset.h);
        const id = addBlock(store, page.id, "image", { assetId: res.asset.id, w: res.asset.w * k, h: res.asset.h * k, at: center() });
        select([id]);
      }
    } catch (e) {
      toast(e instanceof TooLargeError ? t("image.tooBig") : e instanceof MemoryError ? t("memory.failed") : t("image.failed"));
    } finally { setBusy(null); }
  }

  async function onAudioBlob(blob: Blob, recorded: boolean) {
    setBusy(t("audio.saving"));
    try {
      const { asset, reencoded } = await importAudio(blob, book.id, recorded);
      rememberAsset(asset);
      const id = addBlock(store, page.id, "audio", { assetId: asset.id, at: center() });
      select([id]);
      void reencoded;
    } catch (e) {
      toast(e instanceof MemoryError ? t("memory.failed") : t("audio.failed"));
    } finally { setBusy(null); setSheet(null); }
  }

  // ---- pages -------------------------------------------------------------------------------------
  const kind: Kind = book.pageType === "comic" ? "comic" : "picture";
  const addPage = () => {
    const last = pages.filter((p) => p.index >= 0);
    const after = page.index;
    const np = newPage(book.id, after + 1, kind, book.pageType, "4", page.index >= 0 ? page.background : undefined);
    store.update((d) => ({ ...d, pages: [...d.pages.map((p) => (p.index > after ? { ...p, index: p.index + 1 } : p)), np] }));
    void last;
    go(np.id);
  };
  const dupPage = () => {
    if (page.index < 0) return;
    const np: Page = { ...page, id: uid(), index: page.index + 1, panelGrid: page.panelGrid?.map((p) => ({ ...p, id: uid() })) ?? null };
    const panelMap = new Map((page.panelGrid || []).map((p, i) => [p.id, np.panelGrid![i].id]));
    let z = topZ(blocks);
    const copies: Block[] = blocks.map((b) => ({ ...b, id: uid(), pageId: np.id, panelId: b.panelId ? panelMap.get(b.panelId) ?? null : null, z: z++ }));
    store.update((d) => ({ ...d, pages: [...d.pages.map((p) => (p.index > page.index ? { ...p, index: p.index + 1 } : p)), np], blocks: [...d.blocks, ...copies] }));
    go(np.id);
  };
  const [confirmDel, setConfirmDel] = useState(false);
  const delPage = () => {
    const rest = pages.filter((p) => p.index >= 0 && p.id !== page.id);
    if (page.index < 0 || !rest.length) return;
    store.update((d) => ({
      ...d,
      pages: d.pages.filter((p) => p.id !== page.id).map((p) => (p.index > page.index ? { ...p, index: p.index - 1 } : p)),
      blocks: d.blocks.filter((b) => b.pageId !== page.id),
    }));
    setConfirmDel(false);
    setPageId(rest[Math.max(0, Math.min(rest.length - 1, page.index - 1))].id);
  };
  const movePage = (id: string, to: number) => {
    const ordered = pages.filter((p) => p.index >= 0);
    const from = ordered.findIndex((p) => p.id === id);
    if (from < 0 || to === from) return;
    const arr = [...ordered];
    const [m] = arr.splice(from, 1);
    arr.splice(Math.max(0, Math.min(arr.length, to)), 0, m);
    const idx = new Map(arr.map((p, i) => [p.id, i]));
    store.update((d) => ({ ...d, pages: d.pages.map((p) => (idx.has(p.id) && idx.get(p.id) !== p.index ? { ...p, index: idx.get(p.id)! } : p)) }));
  };

  const selected = selection.length ? expandGroups(blocks, selection) : [];
  const selBlocks = blocks.filter((b) => selected.includes(b.id));
  const editBlock = editing ? blocks.find((b) => b.id === editing) : undefined;
  // what the ••• button shows settings for, if anything: the drawing tool, the thing being written in, the
  // selected thing, or the selected comic box
  const ctx: null | "pen" | "block" | "panel" =
    tool !== "select" ? "pen"
    : editBlock ? (settingsFor([editBlock]) ? "block" : null)
    : selBlocks.length ? (settingsFor(selBlocks) ? "block" : null)
    : panel && page.layout === "comic" ? "panel" : null;
  const otherSheet = !!sheet && sheet !== "pen";
  const showSettings = styling && !!ctx && !otherSheet && !editing;
  const writable = (b?: Block) => !!b && !b.styleJson.locked && (b.type === "text" || (b.type === "shape" && b.contentJson.shape !== "line" && b.contentJson.shape !== "arrow"));
  const endTyping = () => { setEditing(null); (document.activeElement as HTMLElement | null)?.blur?.(); };
  const openSettings = () => {
    if (editing) { const id = editing; endTyping(); setSelection([id]); }   // settings need the room the keyboard takes
    setStyling(!styling || !!editing);
  };
  const dotsBtn = ctx && (
    <button className={`btn small icon-only dots ${showSettings ? "active" : ""}`} aria-label={t("settings")} title={t("settings")} aria-pressed={showSettings} onClick={openSettings}><Icon name="dots" size={22} /></button>
  );

  return (
    <div className="editor">
      <header className="topbar">
        <Btn icon="back" label={t("book.close")} iconOnly onClick={() => onNav(onClose)} tone="ghost" />
        <button className="book-title" onClick={() => setBookInfo(true)}>{book.title || t("book.untitled")}</button>
        <div className="spacer" />
        <span className={`save-state ${save}`} role="status" aria-live="polite">{save === "saving" ? t("save.saving") : save === "error" ? t("save.error") : t("save.saved")}</span>
        <Btn icon="undo" label={t("undo")} iconOnly disabled={!store.canUndo} onClick={() => store.undo()} />
        <Btn icon="redo" label={t("redo")} iconOnly disabled={!store.canRedo} onClick={() => store.redo()} />
        <Btn icon="eye" label={t("book.read")} onClick={() => onRead(page.id)} tone="green" />
        <Btn icon="save" label={t("book.export")} onClick={onExport} tone="blue" />
      </header>

      <div className={`workspace ${editing ? "typing" : ""}`}>
        <Canvas store={store} page={page} blocks={blocks} W={W} H={H} tool={tool} penColor={penColor} penSize={penSize} penDashed={penDashed}
          selection={selected} setSelection={select} editing={editing} setEditing={setEditing} panel={panel} setPanel={(id) => { setPanel(id); setStyling(false); if (id) setSheet(null); }} multi={multi} />
        {page.index < 0 && <div className="cover-badge" aria-hidden>📕 {t("page.cover")}</div>}
        {busy && <div className="busy-pill" role="status"><span className="spinner" /> {busy}</div>}
        {!editing && tool === "select" && (() => {
          const order = [...pages].sort((a, b) => a.index - b.index), i = order.findIndex((x) => x.id === page.id);
          const prev = order[i - 1], next = order[i + 1];
          return <>
            {prev && <button className="page-step prev" onClick={() => go(prev.id)} aria-label={t("reader.prev")}><Icon name="back" size={30} /></button>}
            <button className={`page-step next ${next ? "" : "add"}`} onClick={() => (next ? go(next.id) : addPage())} aria-label={next ? t("reader.next") : t("page.add")}>
              <Icon name={next ? "next" : "plus"} size={34} />
            </button>
          </>;
        })()}
        {/* one pill, always in the same place: what you are doing, its ••• settings, and the way out */}
        {editing ? (
          <div className="mode-pill typing-pill">{t("text.edit")} {dotsBtn}
            <button className="btn small tone-green" onClick={() => { endTyping(); setSelection([]); }}>{t("done")}</button>
          </div>
        ) : tool !== "select" ? (
          <div className="mode-pill">
            {tool === "pen" ? t("pen.drawing") : t("pen.erasing")} {dotsBtn}
            <button className="btn small tone-green" onClick={() => { setTool("select"); setSheet(null); setStyling(false); }}>{t("done")}</button>
          </div>
        ) : !otherSheet && (selBlocks.length > 0 || ctx) ? (
          <div className="mode-pill sel-bar">
            {selBlocks.length === 1 && writable(selBlocks[0]) && <button className="btn small tone-purple" onClick={() => { primeKeyboard(); setStyling(false); setEditing(selBlocks[0].id); }}><Icon name="text" size={20} /> {t("text.edit")}</button>}
            {dotsBtn}
            {selBlocks.length > 0 && <button className="btn small icon-only tone-red" aria-label={t("sel.delete")} title={t("sel.delete")} onClick={() => { deleteBlocks(store, selected); select([]); }}><Icon name="trash" size={20} /></button>}
          </div>
        ) : null}
      </div>

      {/* the drawer: one place between the page and the tools. Sheets and settings open here instead of the
          page strip, and the page shrinks to make room, so nothing ever lies on top of anything else */}
      <div className="drawer">
        {sheet === "shapes" && <ShapeSheet onPick={addShape} onClose={() => setSheet(null)} />}
        {sheet === "page" && (
        <PageSheet store={store} page={page} onClose={() => setSheet(null)} onNarrate={() => setNarrate(true)}
          onPickImage={() => { imgTarget.current = { mode: "bg" }; fileImg.current?.click(); }}>
          {page.index >= 0 && (
            <div className="page-actions">
              <Btn icon="copy" label={t("page.duplicate")} small onClick={dupPage} />
              <Btn icon="trash" label={t("page.delete")} small tone="red" onClick={() => setConfirmDel(true)} disabled={pages.filter((p) => p.index >= 0).length < 2} />
            </div>
          )}
        </PageSheet>
      )}
        {sheet === "sound" && <SoundSheet onClose={() => setSheet(null)} onBlob={onAudioBlob} onUpload={() => fileAudio.current?.click()} />}
        {showSettings && ctx === "panel" && <PanelSheet store={store} page={page} panelId={panel!} onClose={() => setStyling(false)} />}

        {!otherSheet && !(showSettings && ctx === "panel") && (showSettings && ctx === "pen"
        ? <PenSettings tool={tool === "eraser" ? "eraser" : "pen"} setTool={setTool} color={penColor} setColor={setPenColor} size={penSize} setSize={setPenSize} dashed={penDashed} setDashed={setPenDashed} />
        : showSettings && ctx === "block" && selBlocks.length === 1
          ? <BlockSettings store={store} block={selBlocks[0]} />
          : <Thumbs pages={pages} blocks={doc.blocks} W={W} H={H} current={page.id} onPick={go} onMove={movePage} onAdd={addPage} />)}
      </div>

      <nav className="toolbar" aria-label={t("tools")}>
        <ToolBtn icon="text" label={t("tool.text")} color="purple" onClick={() => addText(false)} />
        <ToolBtn icon="pen" label={t("tool.draw")} color="pink" active={tool !== "select"} onClick={() => { setTool(tool === "select" ? "pen" : "select"); setSheet(null); setStyling(false); setSelection([]); }} />
        <ToolBtn icon="shapes" label={page.layout === "comic" ? t("tool.bubbles") : t("tool.shapes")} color="orange" active={sheet === "shapes"} onClick={() => setSheet(sheet === "shapes" ? null : "shapes")} />
        <ToolBtn icon="image" label={t("tool.photo")} color="green" onClick={() => { imgTarget.current = { mode: "new" }; setSheet(null); fileImg.current?.click(); }} />
        <ToolBtn icon="mic" label={t("tool.sound")} color="blue" active={sheet === "sound"} onClick={() => setSheet(sheet === "sound" ? null : "sound")} />
        {page.layout === "comic" && <ToolBtn icon="boom" label={t("tool.sfx")} color="red" onClick={() => addText(true)} />}
        <ToolBtn icon="many" label={t("tool.many")} color="teal" active={multi} onClick={() => setMulti(!multi)} />
        <ToolBtn icon="page" label={t("tool.page")} color="yellow" active={sheet === "page"} onClick={() => { setSheet(sheet === "page" ? null : "page"); setSelection([]); }} />
      </nav>

      <input ref={fileImg} type="file" accept="image/*" hidden onChange={(e) => { onImageFile(e.target.files?.[0]); e.target.value = ""; }} />
      <input ref={fileAudio} type="file" accept="audio/*" hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) onAudioBlob(f, false); e.target.value = ""; }} />

      {narrate && <NarrationModal store={store} page={page} onClose={() => setNarrate(false)} />}
      {bookInfo && <BookInfo store={store} onClose={() => setBookInfo(false)} />}
      {confirmDel && (
        <Modal title={t("page.deleteTitle")} onClose={() => setConfirmDel(false)}
          actions={<><Btn label={t("cancel")} onClick={() => setConfirmDel(false)} /><Btn icon="trash" label={t("page.delete")} tone="red" onClick={delPage} /></>}>
          <p>{t("page.deleteText")}</p>
        </Modal>
      )}
    </div>
  );
}

function ToolBtn({ icon, label, color, onClick, active }: { icon: string; label: string; color: string; onClick: () => void; active?: boolean }) {
  return (
    <button className={`tool tone-${color} ${active ? "on" : ""}`} onClick={onClick} aria-pressed={active ?? undefined}>
      <span className="tool-ic"><Icon name={icon} size={28} /></span>
      <span className="tool-label">{label}</span>
    </button>
  );
}

// ---- page strip with drag-to-reorder ---------------------------------------------------------------
function Thumbs({ pages, blocks, W, H, current, onPick, onMove, onAdd }: { pages: Page[]; blocks: Block[]; W: number; H: number; current: string; onPick: (id: string) => void; onMove: (id: string, to: number) => void; onAdd: () => void }) {
  const t = useT();
  const strip = useRef<HTMLDivElement>(null);
  const [drag, setDrag] = useState<{ id: string; x: number; over: number } | null>(null);
  const start = useRef<{ id: string; x: number; y: number; timer: number; active: boolean } | null>(null);
  const th = 84, k = th / H, tw = W * k;
  const indexAt = (clientX: number) => {
    const els = [...(strip.current?.querySelectorAll<HTMLElement>("[data-thumb]:not([data-cover])") || [])];
    let i = 0;
    for (const el of els) { const r = el.getBoundingClientRect(); if (clientX > r.left + r.width / 2) i++; }
    return i;
  };
  return (
    <div className="thumbs" ref={strip} role="listbox" aria-label={t("pages")}>
      {pages.map((p) => (
        <button key={p.id} data-thumb={p.id} data-cover={p.index < 0 ? "1" : undefined} role="option" aria-selected={p.id === current}
          className={`thumb ${p.id === current ? "on" : ""} ${drag?.id === p.id ? "dragging" : ""}`}
          onClick={() => !drag && onPick(p.id)}
          onPointerDown={(e) => {
            if (p.index < 0) return;
            const s = { id: p.id, x: e.clientX, y: e.clientY, timer: 0, active: false };
            // press and hold (or drag sideways with a mouse) to move a page
            s.timer = window.setTimeout(() => { s.active = true; setDrag({ id: p.id, x: e.clientX, over: indexAt(e.clientX) }); navigator.vibrate?.(15); }, e.pointerType === "mouse" ? 0 : 350);
            start.current = s;
            (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
          }}
          onPointerMove={(e) => {
            const s = start.current;
            if (!s) return;
            if (!s.active && Math.hypot(e.clientX - s.x, e.clientY - s.y) > 12) { clearTimeout(s.timer); if (e.pointerType !== "mouse") { start.current = null; return; } }
            if (s.active && Math.abs(e.clientX - s.x) > 6) setDrag({ id: s.id, x: e.clientX, over: indexAt(e.clientX) });
          }}
          onPointerUp={(e) => {
            const s = start.current;
            start.current = null;
            if (s) clearTimeout(s.timer);
            if (s?.active && drag && Math.abs(e.clientX - s.x) > 10) {
              const ordered = pages.filter((x) => x.index >= 0);
              const from = ordered.findIndex((x) => x.id === s.id);
              onMove(s.id, drag.over > from ? drag.over - 1 : drag.over);
              setTimeout(() => setDrag(null), 0);
            } else setDrag(null);
          }}
          onPointerCancel={() => { if (start.current) clearTimeout(start.current.timer); start.current = null; setDrag(null); }}>
          <div className="thumb-page" style={{ width: tw, height: th }}>
            <div style={{ transform: `scale(${k})`, transformOrigin: "0 0", width: W, height: H, pointerEvents: "none" }}>
              <StaticPage page={p} blocks={blocks.filter((b) => b.pageId === p.id)} W={W} H={H} />
            </div>
          </div>
          <span className="thumb-n">{p.index < 0 ? t("page.cover") : p.index + 1}</span>
        </button>
      ))}
      <button className="thumb add" onClick={onAdd} aria-label={t("page.add")}><Icon name="plus" size={32} /><span className="thumb-n">{t("page.addShort")}</span></button>
    </div>
  );
}

function SoundSheet({ onClose, onBlob, onUpload }: { onClose: () => void; onBlob: (b: Blob, recorded: boolean) => void; onUpload: () => void }) {
  const t = useT();
  const [rec, setRec] = useState<Recording | null>(null);
  const [secs, setSecs] = useState(0);
  const [err, setErr] = useState("");
  useEffect(() => { if (!rec) return; const i = setInterval(() => setSecs(Math.floor((performance.now() - rec.started) / 1000)), 250); return () => clearInterval(i); }, [rec]);
  useEffect(() => () => rec?.cancel(), [rec]);
  return (
    <section className="sheet" aria-label={t("tool.sound")}>
      <header><h3>{t("tool.sound")}</h3><button className="btn icon-only" aria-label={t("close")} onClick={() => { rec?.cancel(); onClose(); }}><Icon name="close" /></button></header>
      <div className="sheet-body">
        <div className="big-choices">
          {!rec ? (
            <button className="big-choice tone-red" onClick={async () => { try { setErr(""); setRec(await startRecording()); setSecs(0); } catch { setErr(t("audio.noMic")); } }}>
              <Icon name="mic" size={40} /><span>{t("audio.record")}</span>
            </button>
          ) : (
            <button className="big-choice tone-red recording" onClick={async () => { const r = rec; setRec(null); onBlob(await r.stop(), true); }}>
              <Icon name="stop" size={40} /><span>{t("audio.stop")} · {Math.floor(secs / 60)}:{String(secs % 60).padStart(2, "0")}</span>
            </button>
          )}
          <button className="big-choice tone-blue" onClick={onUpload} disabled={!!rec}><Icon name="upload" size={40} /><span>{t("audio.upload")}</span></button>
        </div>
        {err && <p className="hint warn">{err}</p>}
      </div>
    </section>
  );
}


function NarrationModal({ store, page, onClose }: { store: BookStore; page: Page; onClose: () => void }) {
  const t = useT();
  const book = useStore(store, (s) => s.doc.book);
  const [, bump] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [voice, setVoice] = useState<string | null>(() => { try { return localStorage.getItem("chapbook.voice"); } catch { return null; } });
  useEffect(() => onVoicesChanged(() => bump((n) => n + 1)), []);
  useEffect(() => () => stopSpeaking(), []);
  const voices = voicesFor(book.language);
  const text = pageText(page, store.doc.blocks);
  return (
    <Modal title={t("narration.title")} onClose={onClose}>
      {!speechSupported() ? <p>{t("narration.unsupported")}</p> : (
        <>
          <Field label={t("narration.language")}>
            <select value={book.language.split("-")[0]} onChange={(e) => store.update((d) => ({ ...d, book: { ...d.book, language: e.target.value } }))}>
              {LANGUAGES.map((l) => <option key={l.code} value={l.code}>{l.name}</option>)}
            </select>
          </Field>
          <Field label={t("narration.voice")}>
            <select value={voice || ""} onChange={(e) => { setVoice(e.target.value || null); try { localStorage.setItem("chapbook.voice", e.target.value); } catch {} }}>
              <option value="">{t("narration.anyVoice")}</option>
              {voices.map((v) => <option key={v.name} value={v.name}>{v.name}</option>)}
            </select>
          </Field>
          {!voices.length && <p className="hint warn">{t("narration.noVoices")}</p>}
          <p className="quote">{text || t("narration.empty")}</p>
          <Row>
            {playing
              ? <Btn icon="stop" label={t("audio.stop")} tone="red" onClick={() => { stopSpeaking(); setPlaying(false); }} />
              : <Btn icon="speak" label={t("narration.listen")} tone="purple" disabled={!text} onClick={() => { setPlaying(true); speak(text, book.language, voice, () => setPlaying(false)); }} />}
          </Row>
          <p className="hint">{t("narration.bestEffort")}</p>
        </>
      )}
    </Modal>
  );
}

function BookInfo({ store, onClose }: { store: BookStore; onClose: () => void }) {
  const t = useT();
  const book = useStore(store, (s) => s.doc.book);
  const set = (patch: Partial<typeof book>) => store.update((d) => ({ ...d, book: { ...d.book, ...patch } }), "bookinfo");
  return (
    <Modal title={t("book.about")} onClose={onClose} actions={<Btn icon="check" label={t("done")} tone="green" onClick={onClose} />}>
      <Field label={t("new.title")}><input value={book.title} onChange={(e) => set({ title: e.target.value })} /></Field>
      <Field label={t("new.author")}><input value={book.author} onChange={(e) => set({ author: e.target.value })} /></Field>
      <p className="hint">{t("book.size", { size: fmtBytes(book.bytes) })}</p>
    </Modal>
  );
}
