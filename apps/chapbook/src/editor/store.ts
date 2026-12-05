// The open book: an immutable document with an undo history (150 steps) and a 1s debounced
// autosave that writes only the rows that changed.
import { useSyncExternalStore } from "react";
import { gcAssets, saveDiff } from "../db";
import type { Block, BookDoc, Page } from "../types";

export type SaveState = "saved" | "saving" | "error";
const LIMIT = 150;

export class BookStore {
  doc: BookDoc;
  private saved: BookDoc;
  private past: BookDoc[] = [];
  private future: BookDoc[] = [];
  private subs = new Set<() => void>();
  private timer: number | null = null;
  private inflight: Promise<void> | null = null;
  private coalesceKey: string | null = null;
  private coalesceAt = 0;
  save: SaveState = "saved";
  onBytes: ((n: number) => void) | null = null;

  constructor(doc: BookDoc) { this.doc = doc; this.saved = doc; }

  subscribe = (f: () => void) => { this.subs.add(f); return () => this.subs.delete(f); };
  private emit() { this.subs.forEach((f) => f()); }

  // Apply a change. Changes with the same `coalesce` key within 800 ms share one undo step
  // (dragging, typing, slider moves).
  update(fn: (d: BookDoc) => BookDoc, coalesce?: string) {
    const next = fn(this.doc);
    if (next === this.doc) return;
    const now = performance.now();
    if (!(coalesce && coalesce === this.coalesceKey && now - this.coalesceAt < 800)) {
      this.past.push(this.doc);
      if (this.past.length > LIMIT) this.past.shift();
    }
    this.coalesceKey = coalesce || null;
    this.coalesceAt = now;
    this.future = [];
    this.set(next);
  }
  // end a gesture so the next change starts a new undo step
  seal() { this.coalesceKey = null; }

  private set(next: BookDoc) {
    this.doc = { ...next, book: next.book === this.doc.book ? { ...next.book, updatedAt: Date.now() } : { ...next.book, updatedAt: Date.now() } };
    this.schedule();
    this.emit();
  }

  get canUndo() { return this.past.length > 0; }
  get canRedo() { return this.future.length > 0; }
  undo() { const p = this.past.pop(); if (!p) return; this.future.push(this.doc); this.coalesceKey = null; this.set(p); }
  redo() { const n = this.future.pop(); if (!n) return; this.past.push(this.doc); this.coalesceKey = null; this.set(n); }

  private schedule() {
    this.save = "saving";
    if (this.timer) clearTimeout(this.timer);
    this.timer = window.setTimeout(() => this.flush(), 1000);
  }

  async flush() {
    if (this.timer) { clearTimeout(this.timer); this.timer = null; }
    if (this.inflight) await this.inflight;
    if (this.saved === this.doc) { if (this.save !== "error") this.save = "saved"; this.emit(); return; }
    const target = this.doc;
    this.inflight = (async () => {
      try {
        const bytes = await gcAssets(target);
        const withMeta = { ...target, book: { ...target.book, bytes, lastSavedAt: target.book.lastSavedAt } };
        await saveDiff(this.saved, withMeta);
        this.saved = target;
        this.onBytes?.(bytes);
        this.save = this.doc === target ? "saved" : "saving";
      } catch (e) {
        console.error(e);
        this.save = "error";
      }
    })();
    await this.inflight;
    this.inflight = null;
    this.emit();
    if (this.doc !== this.saved && this.save !== "error") this.schedule();
  }

  get busy() { return this.save === "saving" || !!this.inflight; }

  // ---- helpers -----------------------------------------------------------------------------
  page(id: string) { return this.doc.pages.find((p) => p.id === id); }
  blocksOf(pageId: string) { return this.doc.blocks.filter((b) => b.pageId === pageId); }

  setBlocks(ids: string[], patch: (b: Block) => Partial<Block>, coalesce?: string) {
    const set = new Set(ids);
    this.update((d) => ({ ...d, blocks: d.blocks.map((b) => (set.has(b.id) ? { ...b, ...patch(b) } : b)) }), coalesce);
  }
  setPage(id: string, patch: (p: Page) => Partial<Page>, coalesce?: string) {
    this.update((d) => ({ ...d, pages: d.pages.map((p) => (p.id === id ? { ...p, ...patch(p) } : p)) }), coalesce);
  }
}

export function useStore<T>(store: BookStore, pick: (s: BookStore) => T): T {
  return useSyncExternalStore(store.subscribe, () => pick(store));
}
