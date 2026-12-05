// OPFS helpers that work in any context (window or worker) using the async API.
// Writes from the app go through the storage worker (opfs.worker.ts), which uses sync access handles.
export async function root(): Promise<FileSystemDirectoryHandle> {
  return navigator.storage.getDirectory();
}

export async function dirOf(path: string, create: boolean): Promise<{ dir: FileSystemDirectoryHandle; name: string }> {
  const parts = path.split("/").filter(Boolean);
  const name = parts.pop()!;
  let dir = await root();
  for (const p of parts) dir = await dir.getDirectoryHandle(p, { create });
  return { dir, name };
}

export async function fileHandle(path: string, create = false) {
  const { dir, name } = await dirOf(path, create);
  return dir.getFileHandle(name, { create });
}

/** read a stored file. Returns null when it does not exist. */
export async function readFile(path: string): Promise<File | null> {
  try { return await (await fileHandle(path)).getFile(); }
  catch (e: any) { if (e?.name === "NotFoundError" || e?.name === "TypeMismatchError") return null; throw e; }
}

export async function exists(path: string) { return (await readFile(path)) !== null; }

/** every file under a directory, as full paths, with sizes */
export async function list(dirPath: string): Promise<{ path: string; size: number }[]> {
  const out: { path: string; size: number }[] = [];
  let dir: FileSystemDirectoryHandle;
  try {
    dir = await root();
    for (const p of dirPath.split("/").filter(Boolean)) dir = await dir.getDirectoryHandle(p);
  } catch { return out; }
  async function walk(d: FileSystemDirectoryHandle, prefix: string) {
    for await (const [name, h] of (d as any).entries() as AsyncIterable<[string, FileSystemHandle]>) {
      const p = prefix ? `${prefix}/${name}` : name;
      if (h.kind === "directory") await walk(h as FileSystemDirectoryHandle, p);
      else out.push({ path: p, size: (await (h as FileSystemFileHandle).getFile()).size });
    }
  }
  await walk(dir, dirPath.replace(/\/+$/, ""));
  return out;
}

export async function remove(path: string, recursive = false) {
  try { const { dir, name } = await dirOf(path, false); await dir.removeEntry(name, { recursive }); return true; }
  catch (e: any) { if (e?.name === "NotFoundError") return false; throw e; }
}

/** write with the async API (used when sync access handles are not available) */
export async function writeAsync(path: string, data: BufferSource | Blob) {
  const h = await fileHandle(path, true);
  const w = await (h as any).createWritable();
  await w.write(data);
  await w.close();
}

/** write a whole file. In a dedicated worker this uses a sync access handle; elsewhere the async API. */
export async function writeFile(path: string, data: ArrayBuffer | Blob): Promise<number> {
  const buf = data instanceof Blob ? await data.arrayBuffer() : data;
  const h: any = await fileHandle(path, true);
  if (typeof h.createSyncAccessHandle !== "function" || typeof (globalThis as any).WorkerGlobalScope === "undefined") { await writeAsync(path, buf); return buf.byteLength; }
  // another write to the same path may still hold the lock for a moment
  let ah: any;
  for (let i = 0; ; i++) {
    try { ah = await h.createSyncAccessHandle(); break; }
    catch (e: any) { if (e?.name !== "NoModificationAllowedError" || i > 50) throw e; await new Promise((r) => setTimeout(r, 10)); }
  }
  try {
    ah.truncate(0);
    let off = 0;
    const u8 = new Uint8Array(buf);
    while (off < u8.length) off += ah.write(u8.subarray(off), { at: off });
    ah.flush();
  } finally { ah.close(); }
  return buf.byteLength;
}

