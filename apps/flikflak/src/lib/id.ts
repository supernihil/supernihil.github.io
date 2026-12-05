/** short random ids, url- and filename-safe, sortable by creation time */
export function uid(): string {
  const t = Date.now().toString(36).padStart(9, "0");
  const r = crypto.getRandomValues(new Uint8Array(6));
  return t + Array.from(r, (x) => (x % 36).toString(36)).join("");
}
