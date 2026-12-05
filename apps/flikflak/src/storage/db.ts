// IndexedDB: project summaries, the journal, and small records (sound-shutter calibration, logs).
import { openDB, type DBSchema, type IDBPDatabase } from "idb";
import type { JournalRecord } from "../model/journal";

export interface ProjectSummary {
  id: string;
  name: string;
  created: number;
  updated: number;
  frames: number;
  fps: number;
  /** how many camera angles, when more than one */
  cams?: number;
  /** OPFS path of the thumbnail of the first frame */
  thumb?: string;
  /** seq of the last journal record, also written into manifest.json */
  head: number;
}

interface StapDB extends DBSchema {
  projects: { key: string; value: ProjectSummary; indexes: { updated: number } };
  journal: { key: [string, number]; value: JournalRecord & { pid: string } };
  kv: { key: string; value: unknown };
}

let dbp: Promise<IDBPDatabase<StapDB>> | null = null;
export function db() {
  return (dbp ??= openDB<StapDB>("stap", 1, {
    upgrade(d) {
      d.createObjectStore("projects", { keyPath: "id" }).createIndex("updated", "updated");
      d.createObjectStore("journal", { keyPath: ["pid", "seq"] });
      d.createObjectStore("kv");
    },
    blocking() { dbp?.then((x) => x.close()); dbp = null; },
  }));
}
/** for tests: forget the open connection */
export function resetDb() { dbp = null; }

export async function journalOf(pid: string): Promise<JournalRecord[]> {
  const d = await db();
  const rows = await d.getAll("journal", IDBKeyRange.bound([pid, -Infinity], [pid, Infinity]));
  return rows.map(({ pid: _p, ...r }) => r as JournalRecord);
}

export async function appendJournal(pid: string, recs: JournalRecord[], summary?: Partial<ProjectSummary>) {
  const d = await db();
  const tx = d.transaction(["journal", "projects"], "readwrite");
  // add (not put): a record with an existing seq is a bug, and must fail rather than overwrite history
  for (const r of recs) tx.objectStore("journal").add({ ...r, pid } as any);
  if (summary) {
    const cur = await tx.objectStore("projects").get(pid);
    if (cur) tx.objectStore("projects").put({ ...cur, ...summary });
  }
  await tx.done;
}

export async function kvGet<T>(key: string): Promise<T | undefined> { return (await (await db()).get("kv", key)) as T | undefined; }
export async function kvSet(key: string, value: unknown) { await (await db()).put("kv", value, key); }
