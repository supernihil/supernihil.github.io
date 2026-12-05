import { useEffect, useMemo, useRef, useState } from "react";
import { deleteBook, listBooks, loadBook } from "../db";
import { importChapbook, ImportError } from "../fileio";
import { currentLanguage, useT } from "../i18n";
import { StaticPage } from "../editor/PageView";
import { createBook } from "../templates";
import type { Book, BookDoc } from "../types";
import { PAGE_SIZE } from "../types";
import { Icon } from "../ui/Icon";
import { Btn, Field, Modal, Row } from "../ui/kit";
import { fmtBytes, primeKeyboard } from "../util";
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
          <Btn icon="plus" label={t("shelf.new")} tone="pink" onClick={() => { primeKeyboard(); setCreating(true); }} className="huge" />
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
  const [title, setTitle] = useState("");
  const [busy, setBusy] = useState(false);
  // only a name: every book starts as a picture book with a cover and one page. Pages can become
  // comic pages later, more pages come with +, and the author can be set in the book's info.
  const create = async () => {
    if (busy) return;
    setBusy(true);
    let author = "";
    try { author = localStorage.getItem("chapbook.author") || ""; } catch {}
    const doc = createBook({ title: title.trim() || t("book.untitled"), author, language: currentLanguage(), kind: "picture", aspect: "4:3", grid: "4", pages: 1 });
    try { await putBookDoc(doc); } catch { setBusy(false); return; }
    // ask the browser to keep our storage, but never wait for it: some browsers show a prompt or take seconds
    navigator.storage?.persist?.().catch(() => {});
    (document.activeElement as HTMLElement | null)?.blur?.();   // the name is done: put the keyboard away
    onCreated(doc.book.id);
  };
  return (
    <Modal title={t("new.heading")} onClose={onClose}
      actions={<><Btn label={t("cancel")} onClick={onClose} /><Btn icon="sparkle" label={t("new.create")} tone="pink" onClick={create} disabled={busy} /></>}>
      <form onSubmit={(e) => { e.preventDefault(); create(); }}>
        <Field label={t("new.title")}><input value={title} onChange={(e) => setTitle(e.target.value)} placeholder={t("new.titleHint")} enterKeyHint="go" /></Field>
      </form>
      <p className="hint"><Icon name="info" size={16} /> {t("new.privacy")}</p>
    </Modal>
  );
}
