// Object URLs for thumbnails stored in OPFS, created once per file and kept while the app runs.
import { useEffect, useState } from "react";
import { readFile } from "../storage/opfs-core";

const urls = new Map<string, Promise<string | null>>();
export function thumbUrl(path: string): Promise<string | null> {
  let u = urls.get(path);
  if (!u) {
    // an empty file is one the storage worker has created but not written yet: treat it as missing
    u = readFile(path).then((f) => (f && f.size > 0 ? URL.createObjectURL(f) : null));
    urls.set(path, u);
    u.then((x) => { if (!x) urls.delete(path); });
  }
  return u;
}
export function useThumb(path: string | undefined) {
  const [url, set] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    if (!path) { set(null); return; }
    const tryLoad = (n: number) => thumbUrl(path).then((u) => {
      if (!live) return;
      if (u) set(u);
      else if (n < 5) setTimeout(() => tryLoad(n + 1), 300 * (n + 1)); // the storage worker may still be writing it
    });
    tryLoad(0);
    return () => { live = false; };
  }, [path]);
  return url;
}
