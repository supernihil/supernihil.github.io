// IndexedDB is the source of truth for books and assets. localStorage is only for UI prefs.
import { openDB, type DBSchema, type IDBPDatabase } from "idb";
import type { Asset, Block, Book, BookDoc, Page } from "./types";

interface ChapbookDB extends DBSchema {
  books: { key: string; value: Book };
  pages: { key: string; value: Page; indexes: { bookId: string } };
  blocks: { key: string; value: Block & { bookId: string }; indexes: { pageId: string; bookId: string } };
  assets: { key: string; value: Asset; indexes: { bookId: string } };
  settings: { key: string; value: { key: string; value: unknown } };
}

let dbp: Promise<IDBPDatabase<ChapbookDB>> | null = null;
export function db() {
  dbp ??= openDB<ChapbookDB>("chapbook", 1, {
    upgrade(d) {
      d.createObjectStore("books", { keyPath: "id" });
      d.createObjectStore("pages", { keyPath: "id" }).createIndex("bookId", "bookId");
      const b = d.createObjectStore("blocks", { keyPath: "id" });
      b.createIndex("pageId", "pageId");
      b.createIndex("bookId", "bookId");
      d.createObjectStore("assets", { keyPath: "id" }).createIndex("bookId", "bookId");
      d.createObjectStore("settings", { keyPath: "key" });
    },
  });
  return dbp;
}

export async function listBooks() { return (await db()).getAll("books"); }

export async function loadBook(id: string): Promise<BookDoc | null> {
  const d = await db();
  const book = await d.get("books", id);
  if (!book) return null;
  const pages = (await d.getAllFromIndex("pages", "bookId", id)).sort((a, b) => a.index - b.index);
  const blocks = (await d.getAllFromIndex("blocks", "bookId", id)).map(({ bookId: _b, ...rest }) => rest as Block);
  return { book, pages, blocks };
}

export async function getAsset(id: string) { return (await db()).get("assets", id); }
export async function assetsOf(bookId: string) { return (await db()).getAllFromIndex("assets", "bookId", bookId); }
export async function putAsset(a: Asset) { await (await db()).put("assets", a); }

// Write only what changed between two snapshots of a book.
export async function saveDiff(prev: BookDoc | null, next: BookDoc) {
  const d = await db();
  const tx = d.transaction(["books", "pages", "blocks"], "readwrite");
  const books = tx.objectStore("books"), pages = tx.objectStore("pages"), blocks = tx.objectStore("blocks");
  if (!prev || prev.book !== next.book) books.put(next.book);
  const pp = new Map(prev?.pages.map((p) => [p.id, p]));
  for (const p of next.pages) if (pp.get(p.id) !== p) pages.put(p);
  const np = new Set(next.pages.map((p) => p.id));
  for (const p of prev?.pages || []) if (!np.has(p.id)) pages.delete(p.id);
  const pb = new Map(prev?.blocks.map((b) => [b.id, b]));
  for (const b of next.blocks) if (pb.get(b.id) !== b) blocks.put({ ...b, bookId: next.book.id });
  const nb = new Set(next.blocks.map((b) => b.id));
  for (const b of prev?.blocks || []) if (!nb.has(b.id)) blocks.delete(b.id);
  await tx.done;
}

export async function putBookDoc(doc: BookDoc) { await saveDiff(null, { ...doc, book: { ...doc.book, bytes: doc.book.bytes || contentBytes(doc) } }); }

export async function touchBook(id: string, patch: Partial<Book>) {
  const d = await db();
  const b = await d.get("books", id);
  if (b) await d.put("books", { ...b, ...patch });
}

export async function deleteBook(id: string) {
  const d = await db();
  const tx = d.transaction(["books", "pages", "blocks", "assets"], "readwrite");
  tx.objectStore("books").delete(id);
  for (const k of await tx.objectStore("pages").index("bookId").getAllKeys(id)) tx.objectStore("pages").delete(k);
  for (const k of await tx.objectStore("blocks").index("bookId").getAllKeys(id)) tx.objectStore("blocks").delete(k);
  for (const k of await tx.objectStore("assets").index("bookId").getAllKeys(id)) tx.objectStore("assets").delete(k);
  await tx.done;
}

// The words, drawings and layout of a book (everything except photos and sounds), in bytes.
export function contentBytes(doc: BookDoc) {
  return new Blob([JSON.stringify(doc.pages), JSON.stringify(doc.blocks)]).size;
}

// Remove assets that no block, background or cover refers to any more; returns the book's size in bytes
// (its photos and sounds plus its text, drawings and layout).
export async function gcAssets(doc: BookDoc) {
  const used = new Set<string>();
  for (const b of doc.blocks) if (b.contentJson.assetId) used.add(b.contentJson.assetId);
  for (const p of doc.pages) if (p.background.type === "image") used.add(p.background.assetId);
  const d = await db();
  let bytes = 0;
  for (const a of await d.getAllFromIndex("assets", "bookId", doc.book.id)) {
    if (used.has(a.id)) bytes += a.bytes;
    else await d.delete("assets", a.id);
  }
  return bytes + contentBytes(doc);
}

export async function getSetting<T>(key: string): Promise<T | undefined> {
  return (await (await db()).get("settings", key))?.value as T | undefined;
}
export async function setSetting(key: string, value: unknown) { await (await db()).put("settings", { key, value }); }
