// A whole film as one .zip: stap.json (the project), journal.json (the full edit history) and every original
// file. Thumbnails, proxies and mattes are rebuilt after import.
import { unzip } from "fflate";
import { db, journalOf } from "../storage/db";
import { replay, type JournalRecord } from "../model/journal";
import type { Project } from "../model/types";
import { storage } from "../storage/storage";
import { projectZipIn } from "./exporter";
import { readFile } from "../storage/opfs-core";
import { shareOrDownload, slug } from "../lib/util";
import { uid } from "../lib/id";

export async function exportProjectZip(pid: string) {
  const records = await journalOf(pid);
  const { state } = replay<Project>(records);
  const path = await projectZipIn(pid, JSON.stringify({ format: "stap/1", project: state }), JSON.stringify(records));
  const f = await readFile(path);
  if (!f) throw new Error("zip missing");
  // copy into memory first: the OPFS file is removed below, and a download reads it later
  await shareOrDownload(new File([await f.arrayBuffer()], `${slug(state.name)}.flikflak.zip`, { type: "application/zip" }));
  await storage.remove(path);
}

/** rewrite every projects/<old>/ path in a JSON value to projects/<new>/ */
function repath<T>(v: T, from: string, to: string): T {
  return JSON.parse(JSON.stringify(v).split(`projects/${from}/`).join(`projects/${to}/`));
}

export async function importProjectZip(file: File): Promise<string> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  const files = await new Promise<Record<string, Uint8Array>>((res, rej) => unzip(bytes, (e, d) => (e ? rej(e) : res(d))));
  const dec = new TextDecoder();
  if (!files["stap.json"]) throw new Error("not a FlikFlak film");
  const meta = JSON.parse(dec.decode(files["stap.json"]));
  const old: Project = meta.project;
  const id = uid();
  let records: JournalRecord[] = files["journal.json"] ? JSON.parse(dec.decode(files["journal.json"])) : [{ seq: 0, kind: "base", state: old, at: Date.now() }];
  records = repath(records, old.id, id).map((r) => (r.kind === "base" ? { ...r, state: { ...(r.state as Project), id } } : r));
  const { state, head } = replay<Project>(records);
  // originals first; the project record goes in last, so a failed import leaves nothing half-visible
  for (const [name, data] of Object.entries(files)) {
    if (name === "stap.json" || name === "journal.json" || name.endsWith("/")) continue;
    if (!/^(frames|plates|layers|audio)\//.test(name)) continue;
    await storage.write(`projects/${id}/${name}`, data.slice().buffer);
  }
  const originals = [...state.frames, ...state.plates, ...state.frames.flatMap((f) => [...Object.values(f.shots || {}), ...(f.bg ? [{ file: f.bg }] : [])])];
  for (const f of originals) {
    const fid = f.file.split("/").pop()!.replace(/\.[^.]+$/, "");
    await storage.derive(f.file, { proxy: `projects/${id}/cache/proxy/${fid}.jpg`, thumb: `projects/${id}/cache/thumb/${fid}.jpg` }).catch(() => {});
  }
  if (state.plateMedian) {
    const mid = state.plateMedian.split("/").pop()!.replace(/\.[^.]+$/, "");
    await storage.derive(state.plateMedian, { proxy: `projects/${id}/cache/proxy/${mid}.jpg`, thumb: `projects/${id}/cache/thumb/${mid}.jpg` }).catch(() => {});
  }
  const d = await db();
  const tx = d.transaction(["projects", "journal"], "readwrite");
  for (const r of records) tx.objectStore("journal").add({ ...r, pid: id } as any);
  const now = Date.now();
  tx.objectStore("projects").add({ id, name: state.name, created: now, updated: now, frames: state.frames.length, fps: state.fps, head, thumb: state.frames[0] ? `projects/${id}/cache/thumb/${state.frames[0].id}.jpg` : undefined });
  await tx.done;
  return id;
}
