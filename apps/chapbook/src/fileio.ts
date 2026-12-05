// .chapbook files: a zip with manifest.json (schema version, book, pages, blocks, asset index)
// and assets/. Import always creates a NEW book; nothing existing is overwritten.
import JSZip from "jszip";
import { assetsOf, getSetting, loadBook, putAsset, putBookDoc, setSetting, touchBook } from "./db";
import type { Asset, Block, Book, BookDoc, Page } from "./types";
import { dateStamp, download, slugify, uid } from "./util";

export const SCHEMA = 1;
const EXT: Record<string, string> = { "image/webp": "webp", "image/png": "png", "image/jpeg": "jpg", "audio/webm": "webm", "audio/ogg": "ogg", "audio/mp4": "m4a", "audio/mpeg": "mp3" };

interface Manifest {
  app: "chapbook"; schema: number; exportedAt: string;
  book: Book; pages: Page[]; blocks: Block[];
  assets: (Omit<Asset, "blob" | "bookId"> & { file: string })[];
}

export async function buildChapbook(bookId: string): Promise<{ blob: Blob; name: string }> {
  const doc = await loadBook(bookId);
  if (!doc) throw new Error("missing book");
  const assets = await assetsOf(bookId);
  const zip = new JSZip();
  const index: Manifest["assets"] = [];
  for (const a of assets) {
    const file = `assets/${a.id}.${EXT[a.mime.split(";")[0]] || "bin"}`;
    zip.file(file, a.blob);
    const { blob: _b, bookId: _k, ...rest } = a;
    index.push({ ...rest, file });
  }
  const manifest: Manifest = { app: "chapbook", schema: SCHEMA, exportedAt: new Date().toISOString(), book: doc.book, pages: doc.pages, blocks: doc.blocks, assets: index };
  zip.file("manifest.json", JSON.stringify(manifest));
  const blob = await zip.generateAsync({ type: "blob", mimeType: "application/zip", compression: "STORE" });  // media is already compressed
  return { blob, name: `${slugify(doc.book.title)}-${dateStamp()}.chapbook` };
}

export class ImportError extends Error { constructor(public code: "notzip" | "manifest" | "newer" | "broken") { super(code); } }

export async function importChapbook(file: Blob): Promise<string> {
  let zip: JSZip;
  try { zip = await JSZip.loadAsync(file); } catch { throw new ImportError("notzip"); }
  const mf = zip.file("manifest.json");
  if (!mf) throw new ImportError("manifest");
  let m: Manifest;
  try { m = JSON.parse(await mf.async("string")); } catch { throw new ImportError("manifest"); }
  if (m.app !== "chapbook" || typeof m.schema !== "number" || !m.book || !Array.isArray(m.pages) || !Array.isArray(m.blocks) || !Array.isArray(m.assets)) throw new ImportError("manifest");
  if (m.schema > SCHEMA) throw new ImportError("newer");

  // fresh ids for everything, so an import never collides with a book already on this device
  const bookId = uid();
  const pageIds = new Map(m.pages.map((p) => [p.id, uid()]));
  const assetIds = new Map(m.assets.map((a) => [a.id, uid()]));
  const blockIds = new Map(m.blocks.map((b) => [b.id, uid()]));
  const panelIds = new Map<string, string>();
  for (const p of m.pages) for (const pn of p.panelGrid || []) panelIds.set(pn.id, uid());
  const groupIds = new Map<string, string>();
  const gid = (g?: string | null) => (g ? (groupIds.get(g) ?? (groupIds.set(g, uid()), groupIds.get(g)!)) : g ?? null);

  let bytes = 0;
  for (const a of m.assets) {
    const f = zip.file(a.file);
    if (!f) throw new ImportError("broken");
    const blob = new Blob([await f.async("arraybuffer")], { type: a.mime });
    const { file: _f, ...rest } = a;
    await putAsset({ ...rest, id: assetIds.get(a.id)!, bookId, blob, bytes: blob.size });
    bytes += blob.size;
  }
  const pages: Page[] = m.pages.map((p) => ({
    ...p, id: pageIds.get(p.id)!, bookId,
    panelGrid: p.panelGrid ? p.panelGrid.map((pn) => ({ ...pn, id: panelIds.get(pn.id)! })) : null,
    background: p.background.type === "image" ? { ...p.background, assetId: assetIds.get(p.background.assetId) || "" } : p.background,
  }));
  const blocks: Block[] = m.blocks.filter((b) => pageIds.has(b.pageId)).map((b) => ({
    ...b, id: blockIds.get(b.id)!, pageId: pageIds.get(b.pageId)!,
    panelId: b.panelId ? panelIds.get(b.panelId) ?? null : null,
    styleJson: { ...b.styleJson, groupId: gid(b.styleJson.groupId) },
    contentJson: b.contentJson.assetId ? { ...b.contentJson, assetId: assetIds.get(b.contentJson.assetId) } : b.contentJson,
  }));
  const now = Date.now();
  const coverPage = pageIds.get(m.book.coverJson?.pageId) || pages.find((p) => p.index === -1)?.id || pages[0]?.id;
  const book: Book = { ...m.book, id: bookId, coverJson: { pageId: coverPage }, createdAt: m.book.createdAt || now, updatedAt: now, lastSavedAt: now, lastOpenedAt: now, bytes };
  const doc: BookDoc = { book, pages, blocks };
  await putBookDoc(doc);
  return bookId;
}

// ---- Save to file (Chromium: File System Access with a remembered handle) ---------------------
export const canSaveInPlace = () => typeof (window as any).showSaveFilePicker === "function";

export async function saveToFile(bookId: string, pickNew = false): Promise<"saved" | "downloaded" | "cancelled"> {
  const { blob, name } = await buildChapbook(bookId);
  if (!canSaveInPlace()) { download(blob, name); await touchBook(bookId, { lastSavedAt: Date.now() }); return "downloaded"; }
  let handle = pickNew ? undefined : await getSetting<any>(`handle:${bookId}`);
  try {
    if (handle && (await handle.queryPermission?.({ mode: "readwrite" })) !== "granted") {
      if ((await handle.requestPermission?.({ mode: "readwrite" })) !== "granted") handle = undefined;
    }
    if (!handle) {
      handle = await (window as any).showSaveFilePicker({ suggestedName: name, types: [{ description: "Chapbook", accept: { "application/zip": [".chapbook"] } }] });
      await setSetting(`handle:${bookId}`, handle);
    }
    const w = await handle.createWritable();
    await w.write(blob);
    await w.close();
    await touchBook(bookId, { lastSavedAt: Date.now() });
    return "saved";
  } catch (e) {
    if ((e as any)?.name === "AbortError") return "cancelled";
    throw e;
  }
}

export async function downloadChapbook(bookId: string) {
  const { blob, name } = await buildChapbook(bookId);
  download(blob, name);
  await touchBook(bookId, { lastSavedAt: Date.now() });
}

export async function hasFileHandle(bookId: string) { return !!(await getSetting(`handle:${bookId}`)); }
