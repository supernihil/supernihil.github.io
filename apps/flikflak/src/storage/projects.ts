// Project lifecycle: create, open (replay the journal), save manifest, delete, vacuum.
import { replay, Journal, type JournalRecord } from "../model/journal";
import { filesIn } from "../model/ops";
import { DEFAULT_MATTE, IDENTITY, type Project, type Track } from "../model/types";
import { uid } from "../lib/id";
import { appendJournal, db, journalOf, type ProjectSummary } from "./db";
import { idOf, P, persist, storage } from "./storage";

export function newProjectState(name: string, id = uid()): Project {
  const camera: Track = {
    id: uid(), type: "camera", name: "camera", blend: "normal", opacity: 1, hidden: false, keyed: false,
    clips: [{ id: uid(), src: { kind: "frames" }, start: 0, len: 0, offset: 0, speed: 1, transform: { ...IDENTITY }, opacity: 1 }],
  };
  const background: Track = {
    id: uid(), type: "background", name: "background", blend: "normal", opacity: 1, hidden: false,
    clips: [{ id: uid(), src: { kind: "solid", color: "#ffffff" }, start: 0, len: 0, offset: 0, speed: 1, transform: { ...IDENTITY }, opacity: 1 }],
  };
  return {
    v: 1, id, name, fps: 12, width: 1920, height: 1080, created: Date.now(),
    frames: [], plates: [], assets: [], tracks: [background, camera],
    matte: { mode: "auto", params: { ...DEFAULT_MATTE } },
  };
}

export async function listProjects(): Promise<ProjectSummary[]> {
  const all = await (await db()).getAll("projects");
  return all.sort((a, b) => b.updated - a.updated);
}

export async function createProject(name: string): Promise<string> {
  const state = newProjectState(name.trim() || "Film");
  const now = Date.now();
  const d = await db();
  const tx = d.transaction(["projects", "journal"], "readwrite");
  tx.objectStore("projects").add({ id: state.id, name: state.name, created: now, updated: now, frames: 0, fps: state.fps, head: 0 });
  tx.objectStore("journal").add({ pid: state.id, seq: 0, kind: "base", state, at: now } as any);
  await tx.done;
  // ask the browser not to evict our films when space runs low; it may say no, which is fine
  persist();
  await writeManifest(state, 0);
  return state.id;
}

export async function writeManifest(state: Project, head: number) {
  const body = JSON.stringify({ format: "stap/1", head, savedAt: Date.now(), project: state });
  await storage.write(P.manifest(state.id), new Blob([body], { type: "application/json" }));
}

/** an open project: the journal plus the writer that keeps IndexedDB and manifest.json up to date */
export interface OpenProject {
  journal: Journal<Project>;
  /** resolves when everything committed so far is on disk */
  flush(): Promise<void>;
  close(): Promise<void>;
}

export async function openProject(pid: string): Promise<OpenProject> {
  const records = await journalOf(pid);
  const r = replay<Project>(records);
  let queue: JournalRecord[] = [];
  let writing: Promise<void> = Promise.resolve();
  let manifestTimer: any = 0;
  const summaryOf = (s: Project, head: number): Partial<ProjectSummary> => ({
    name: s.name, frames: s.frames.length, fps: s.fps, updated: Date.now(), head, cams: (s.angles?.length || 1) > 1 ? s.angles!.length : undefined,
    thumb: s.frames[0] ? P.thumb(pid, s.frames[0].id) : undefined,
  });
  const drain = () => {
    if (!queue.length) return writing;
    const batch = queue;
    queue = [];
    writing = writing.then(() => appendJournal(pid, batch, summaryOf(journal.state, batch[batch.length - 1].seq)));
    clearTimeout(manifestTimer);
    manifestTimer = setTimeout(() => { writing = writing.then(() => writeManifest(journal.state, journal.head)).catch(() => {}); }, 800);
    return writing;
  };
  const journal = new Journal<Project>(r, (rec) => {
    queue.push(rec);
    queueMicrotask(drain);
  });
  return {
    journal,
    flush: () => drain(),
    async close() {
      await drain();
      clearTimeout(manifestTimer);
      await writeManifest(journal.state, journal.head).catch(() => {});
    },
  };
}

export async function deleteProject(pid: string) {
  const d = await db();
  const tx = d.transaction(["projects", "journal"], "readwrite");
  tx.objectStore("projects").delete(pid);
  tx.objectStore("journal").delete(IDBKeyRange.bound([pid, -Infinity], [pid, Infinity]));
  await tx.done;
  await storage.remove(P.dir(pid), true);
}

/**
 * Which stored files are not needed any more. Originals (frames, plates, layers, audio) are needed while the
 * current state mentions them. Derived files (proxies, thumbnails, mattes) are needed while their source frame is.
 * Manifest and export checkpoints are left alone.
 */
export function reclaimable(state: Project, files: string[]): string[] {
  const live = filesIn(state);
  // derived files are named after the original they come from (or the frame, for older films)
  const liveIds = new Set([...state.frames.map((f) => f.id), ...state.plates.map((p) => p.id), ...[...live].map(idOf)]);
  const out: string[] = [];
  for (const f of files) {
    const rel = f.split("/").slice(2).join("/"); // drop projects/{pid}
    if (/^(frames|plates|layers|audio)\//.test(rel)) { if (!live.has(f)) out.push(f); }
    else if (/^cache\/(proxy|thumb)\//.test(rel)) { if (!liveIds.has(idOf(f))) out.push(f); }
    else if (/^cache\/mattes\//.test(rel)) { if (!liveIds.has(idOf(f).split("_")[0])) out.push(f); }
  }
  return out;
}

/**
 * Vacuum: squash the journal to one base record (this ends undo history), then delete files nothing needs.
 * The project must not be open while this runs.
 */
export async function vacuum(pid: string): Promise<{ files: number; bytes: number }> {
  const records = await journalOf(pid);
  const { state, head } = replay<Project>(records);
  const d = await db();
  const tx = d.transaction(["journal"], "readwrite");
  // write the new base after the current head first, then drop everything before it
  await tx.objectStore("journal").add({ pid, seq: head + 1, kind: "base", state, at: Date.now() } as any);
  await tx.objectStore("journal").delete(IDBKeyRange.bound([pid, -Infinity], [pid, head]));
  await tx.done;
  const all = await storage.list(P.dir(pid));
  const dead = reclaimable(state, all.map((f) => f.path));
  let bytes = 0;
  for (const f of dead) { bytes += all.find((x) => x.path === f)?.size || 0; await storage.remove(f); }
  await writeManifest(state, head + 1);
  return { files: dead.length, bytes };
}
