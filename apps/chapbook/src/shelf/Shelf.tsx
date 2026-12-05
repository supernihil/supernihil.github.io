import { useEffect, useMemo, useRef, useState } from "react";
import { deleteBook, listBooks, loadBook } from "../db";
import { importChapbook, ImportError } from "../fileio";
import { currentLanguage, useT } from "../i18n";
import { GRID_PRESETS, type GridPreset } from "../comic";
import { StaticPage } from "../editor/PageView";
import { GridIcon } from "../editor/sheets";
import { createBook, KINDS, type Kind } from "../templates";
import type { Aspect, Book, BookDoc } from "../types";
import { PAGE_SIZE } from "../types";
import { Icon } from "../ui/Icon";
import { Btn, Field, Modal, Row } from "../ui/kit";
import { fmtBytes } from "../util";
import { putBookDoc } from "../db";

const BIG = 40 * 1024 * 1024;

export function Shelf({ onOpen, onRead, onExport, toast }: { onOpen: (id: string) => void; onRead: (id: string) => void; onExport: (id: string) => void; toast: (s: string) => void }) {
  const t = useT();
  const [books, setBooks] = useState<Book[] | null>(null);
  const [sort, setSort] = useState<"recent" | "size">("recent");
  const [creating, setCreating] = useState(false);
  const [del, setDel] = useState<Book | null>(null);
  const file = useRef<HTMLInputElement>(null);
  const refresh = () => listBooks().then(setBooks);
  useEffect(() => { refresh(); }, []);

  const sorted = useMemo(() => [...(books || [])].sort((a, b) => sort === "size" ? b.bytes - a.bytes : (b.lastOpenedAt || b.updatedAt) - (a.lastOpenedAt || a.updatedAt)), [books, sort]);
  const largest = Math.max(0, ...(books || []).map((b) => b.bytes));

  async function onImport(f?: File) {
    if (!f) return;
    try {
      const id = await importChapbook(f);
      toast(t("import.done"));
      onOpen(id);
    } catch (e) {
      const code = e instanceof ImportError ? e.code : "broken";
      toast(t(`import.${code}`));
    }
  }

  return (
    <main className="shelf">
      <section className="shelf-hero">
        <h1>{t("shelf.title")}</h1>
        <p>{t("shelf.lede")}</p>
        <Row wrap>
          <Btn icon="plus" label={t("shelf.new")} tone="pink" onClick={() => setCreating(true)} className="huge" />
          <Btn icon="folder" label={t("shelf.import")} tone="blue" onClick={() => file.current?.click()} className="huge" />
        </Row>
        <input ref={file} type="file" accept=".chapbook,application/zip" hidden onChange={(e) => { onImport(e.target.files?.[0]); e.target.value = ""; }} />
      </section>

      {books && books.length > 1 && (
        <Row>
          <span className="sort-label">{t("shelf.sort")}</span>
          <Btn small label={t("shelf.sortRecent")} active={sort === "recent"} onClick={() => setSort("recent")} />
          <Btn small label={t("shelf.sortSize")} active={sort === "size"} onClick={() => setSort("size")} />
        </Row>
      )}

      {books && books.length === 0 && (
        <div className="empty">
          <div className="empty-art" aria-hidden>📚✨</div>
          <h2>{t("shelf.emptyTitle")}</h2>
          <p>{t("shelf.emptyText")}</p>
        </div>
      )}

      <div className="books">
        {sorted.map((b) => (
          <article key={b.id} className="book-card">
            <button className="cover" onClick={() => onOpen(b.id)} aria-label={t("shelf.openBook", { title: b.title || t("book.untitled") })}>
              <CoverThumb book={b} />
            </button>
            <div className="book-meta">
              <h3>{b.title || t("book.untitled")}</h3>
              {b.author && <p className="by">{b.author}</p>}
              <p className="facts">
                <span className={b.bytes >= BIG || (b.bytes === largest && b.bytes > 5 * 1024 * 1024) ? "big" : ""}>{fmtBytes(b.bytes, currentLanguage())}{b.bytes >= BIG ? ` · ${t("shelf.big")}` : ""}</span>
                <span>{t("shelf.opened", { date: new Date(b.lastOpenedAt || b.updatedAt).toLocaleDateString(currentLanguage()) })}</span>
              </p>
              <Row wrap>
                <Btn icon="pen" label={t("shelf.edit")} small tone="purple" onClick={() => onOpen(b.id)} />
                <Btn icon="eye" label={t("book.read")} small tone="green" onClick={() => onRead(b.id)} />
                <Btn icon="save" label={t("book.export")} small tone="blue" onClick={() => onExport(b.id)} />
                <Btn icon="trash" label={t("shelf.delete")} small iconOnly tone="red" onClick={() => setDel(b)} />
              </Row>
            </div>
          </article>
        ))}
      </div>

      {creating && <NewBook onClose={() => setCreating(false)} onCreated={(id) => { setCreating(false); onOpen(id); }} />}
      {del && (
        <Modal title={t("shelf.deleteTitle")} onClose={() => setDel(null)}
          actions={<><Btn label={t("cancel")} onClick={() => setDel(null)} /><Btn icon="trash" label={t("shelf.deleteYes")} tone="red" onClick={async () => { await deleteBook(del.id); setDel(null); refresh(); }} /></>}>
          <p>{t("shelf.deleteText", { title: del.title || t("book.untitled") })}</p>
        </Modal>
      )}
    </main>
  );
}

function CoverThumb({ book }: { book: Book }) {
  const [doc, setDoc] = useState<BookDoc | null>(null);
  const ref = useRef<HTMLDivElement>(null);
  // only load covers that are on screen
  useEffect(() => {
    const io = new IntersectionObserver(([e]) => { if (e.isIntersecting) { loadBook(book.id).then(setDoc); io.disconnect(); } });
    io.observe(ref.current!);
    return () => io.disconnect();
  }, [book.id, book.updatedAt]);
  const { w: W, h: H } = PAGE_SIZE[book.aspect];
  const th = 190, k = th / H;
  const cover = doc?.pages.find((p) => p.id === book.coverJson.pageId) || doc?.pages[0];
  return (
    <div ref={ref} className="cover-thumb" style={{ width: W * k, height: th }}>
      {doc && cover && (
        <div style={{ transform: `scale(${k})`, transformOrigin: "0 0", width: W, height: H, pointerEvents: "none" }}>
          <StaticPage page={cover} blocks={doc.blocks.filter((b) => b.pageId === cover.id)} W={W} H={H} />
        </div>
      )}
    </div>
  );
}

function NewBook({ onClose, onCreated }: { onClose: () => void; onCreated: (id: string) => void }) {
  const t = useT();
  const [kind, setKind] = useState<Kind>("picture");
  const [aspect, setAspect] = useState<Aspect>("4:3");
  const [grid, setGrid] = useState<GridPreset>("4");
  const [title, setTitle] = useState("");
  const [author, setAuthor] = useState(() => { try { return localStorage.getItem("chapbook.author") || ""; } catch { return ""; } });
  const [busy, setBusy] = useState(false);
  const pick = (k: Kind) => { setKind(k); setAspect(KINDS.find((x) => x.kind === k)!.aspect); };
  // a book starts with a cover and one page; more pages are added with + in the editor
  const create = async () => {
    if (busy) return;
    setBusy(true);
    const doc = createBook({ title: title.trim() || t("book.untitled"), author: author.trim(), language: currentLanguage(), kind, aspect, grid, pages: 1 });
    try { localStorage.setItem("chapbook.author", author.trim()); } catch {}
    try { await putBookDoc(doc); } catch { setBusy(false); return; }
    // ask the browser to keep our storage, but never wait for it: some browsers show a prompt or take seconds
    navigator.storage?.persist?.().catch(() => {});
    onCreated(doc.book.id);
  };
  return (
    <Modal title={t("new.heading")} onClose={onClose} wide
      actions={<><Btn label={t("cancel")} onClick={onClose} /><Btn icon="sparkle" label={t("new.create")} tone="pink" onClick={create} disabled={busy} /></>}>
      <h4>{t("new.kind")}</h4>
      <div className="kind-picker">
        {KINDS.map((k) => (
          <button key={k.kind} className={`kind ${kind === k.kind ? "on" : ""}`} onClick={() => pick(k.kind)} aria-pressed={kind === k.kind}>
            <span className="kind-emoji" aria-hidden>{k.emoji}</span>
            <b>{t(`kind.${k.kind}`)}</b>
            <small>{t(`kind.${k.kind}.hint`)}</small>
          </button>
        ))}
      </div>
      <Field label={t("new.title")}><input value={title} onChange={(e) => setTitle(e.target.value)} placeholder={t("new.titleHint")} /></Field>
      <Field label={t("new.author")}><input value={author} onChange={(e) => setAuthor(e.target.value)} placeholder={t("new.authorHint")} /></Field>
      <h4>{t("new.shape")}</h4>
      <div className="aspect-picker">
        {(["4:3", "3:4", "1:1"] as Aspect[]).map((a) => (
          <button key={a} className={`aspect ${aspect === a ? "on" : ""}`} onClick={() => setAspect(a)} aria-pressed={aspect === a}>
            <span className="aspect-box" style={{ aspectRatio: a.replace(":", "/") }} />
            <span>{t(`aspect.${a}`)}</span>
          </button>
        ))}
      </div>
      {kind === "comic" && (
        <>
          <h4>{t("new.panels")}</h4>
          <div className="grid-picker">
            {GRID_PRESETS.map((g) => (
              <button key={g} className={`grid-opt ${grid === g ? "on" : ""}`} onClick={() => setGrid(g)} aria-pressed={grid === g} aria-label={t("comic.grid", { n: g })}><GridIcon preset={g} /></button>
            ))}
          </div>
        </>
      )}
      <p className="hint"><Icon name="info" size={16} /> {t("new.privacy")}</p>
    </Modal>
  );
}
