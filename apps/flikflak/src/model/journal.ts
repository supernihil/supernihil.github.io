// The append-only journal, as pure functions. Storage (IndexedDB) lives in storage/journal-store.ts.
//
// Records are never rewritten. Undo and redo are records too:
//   base  — a whole project state (first record, and the first record after a vacuum)
//   op    — a patch, with its inverse
//   undo  — "the latest done op is undone"
//   redo  — "the latest undone op is done again"
// Replaying the records with two stacks gives the same state the editor had, every time.
import { apply, type Op } from "./ops";

export type JournalRecord =
  | { seq: number; kind: "base"; state: unknown; at: number }
  | { seq: number; kind: "op"; op: Op; inv: Op; label: string; at: number }
  | { seq: number; kind: "undo"; at: number }
  | { seq: number; kind: "redo"; at: number };

export interface Replayed<S> {
  state: S;
  done: Extract<JournalRecord, { kind: "op" }>[]; // undo stack, oldest first
  undone: Extract<JournalRecord, { kind: "op" }>[]; // redo stack, most recently undone last
  head: number; // seq of the last record
}

export function replay<S>(records: JournalRecord[]): Replayed<S> {
  let state: S | undefined;
  let done: Replayed<S>["done"] = [];
  let undone: Replayed<S>["undone"] = [];
  let head = -1;
  for (const r of records) {
    if (r.seq <= head) throw new Error(`journal out of order at ${r.seq}`);
    head = r.seq;
    if (r.kind === "base") {
      state = structuredClone(r.state) as S;
      done = [];
      undone = [];
      continue;
    }
    if (state === undefined) throw new Error("journal has no base record");
    if (r.kind === "op") {
      state = apply(state, r.op).state;
      done.push(r);
      undone = [];
    } else if (r.kind === "undo") {
      const x = done.pop();
      if (!x) continue; // nothing to undo: harmless
      state = apply(state, x.inv).state;
      undone.push(x);
    } else if (r.kind === "redo") {
      const x = undone.pop();
      if (!x) continue;
      state = apply(state, x.op).state;
      done.push(x);
    }
  }
  if (state === undefined) throw new Error("empty journal");
  return { state, done, undone, head };
}

/** the live, in-memory journal of an open project. `persist` is called with each new record, in order. */
export class Journal<S> {
  state: S;
  done: Replayed<S>["done"];
  undone: Replayed<S>["undone"];
  head: number;
  constructor(r: Replayed<S>, private persist: (rec: JournalRecord) => void) {
    this.state = r.state;
    this.done = r.done;
    this.undone = r.undone;
    this.head = r.head;
  }
  private next() { return ++this.head; }

  commit(op: Op, label: string): S {
    const { state, inverse } = apply(this.state, op);
    const rec = { seq: this.next(), kind: "op" as const, op, inv: inverse, label, at: Date.now() };
    this.state = state;
    this.done.push(rec);
    this.undone = [];
    this.persist(rec);
    return state;
  }
  get canUndo() { return this.done.length > 0; }
  get canRedo() { return this.undone.length > 0; }
  get undoLabel() { return this.done[this.done.length - 1]?.label; }
  get redoLabel() { return this.undone[this.undone.length - 1]?.label; }

  undo(): S {
    const x = this.done.pop();
    if (!x) return this.state;
    this.state = apply(this.state, x.inv).state;
    this.undone.push(x);
    this.persist({ seq: this.next(), kind: "undo", at: Date.now() });
    return this.state;
  }
  redo(): S {
    const x = this.undone.pop();
    if (!x) return this.state;
    this.state = apply(this.state, x.op).state;
    this.done.push(x);
    this.persist({ seq: this.next(), kind: "redo", at: Date.now() });
    return this.state;
  }
}
