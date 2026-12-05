// Main-thread side of storage: the worker for writes, the async OPFS API for reads.
import { client } from "../lib/rpc";
import type { StorageHandlers } from "./opfs.worker";
import { list, readFile, remove } from "./opfs-core";
import OpfsWorker from "./opfs.worker?worker";

let c: ReturnType<typeof client<StorageHandlers>> | null = null;
const w = () => (c ??= client<StorageHandlers>(new OpfsWorker()));

export const storage = {
  write: (path: string, data: ArrayBuffer | Blob) => (data instanceof ArrayBuffer ? w().call("write", [path, data], [data]) : w().call("write", [path, data])),
  still: (bmp: ImageBitmap, paths: { file: string; proxy: string; thumb: string }, quality?: number) => w().call("still", [bmp, paths, quality], [bmp]),
  warm: (bmp: ImageBitmap) => w().call("warm", [bmp], [bmp]),
  derive: (src: string, paths: { proxy: string; thumb: string }) => w().call("derive", [src, paths]),
  read: readFile,
  list,
  remove,
};

/** paths inside a project */
export const P = {
  dir: (pid: string) => `projects/${pid}`,
  manifest: (pid: string) => `projects/${pid}/manifest.json`,
  frame: (pid: string, id: string) => `projects/${pid}/frames/${id}.jpg`,
  plate: (pid: string, id: string) => `projects/${pid}/plates/${id}.jpg`,
  layer: (pid: string, id: string, ext: string) => `projects/${pid}/layers/${id}.${ext}`,
  audio: (pid: string, id: string, ext: string) => `projects/${pid}/audio/${id}.${ext}`,
  matte: (pid: string, key: string) => `projects/${pid}/cache/mattes/${key}.bin`,
  proxy: (pid: string, id: string) => `projects/${pid}/cache/proxy/${id}.jpg`,
  thumb: (pid: string, id: string) => `projects/${pid}/cache/thumb/${id}.jpg`,
  export: (pid: string, job: string) => `projects/${pid}/export/${job}`,
};

/** the id part of an OPFS file path: projects/x/frames/abc.jpg → abc */
export const idOf = (path: string) => path.split("/").pop()!.replace(/\.[^.]+$/, "");

export async function estimate() {
  try { const e = await navigator.storage.estimate(); return { usage: e.usage || 0, quota: e.quota || 0 }; }
  catch { return { usage: 0, quota: 0 }; }
}
export async function persisted() { try { return await navigator.storage.persisted(); } catch { return false; } }
export async function persist() { try { return await navigator.storage.persist(); } catch { return false; } }
