// Memory manager: a live estimate of what the open book costs (its asset bytes plus a floor for the
// decoded bitmaps of the visible page) against a budget from deviceMemory.
import { useSyncExternalStore } from "react";

export type MemState = "ok" | "near" | "high";

const MB = 1024 * 1024;
const dm = (navigator as any).deviceMemory as number | undefined;
export const BUDGET = dm ? Math.min(dm * 1024 * MB * 0.35, 250 * MB) : 150 * MB;

let openBytes = 0;          // asset bytes of books open in this session (one at a time)
let decodedFloor = 0;       // w*h*4 of images on the visible page
let forced = 0;             // dev/test: ?memtest=high adds this much
let quota: { usage: number; quota: number } | null = null;
let snapshot: { used: number; budget: number; state: MemState; quota: { usage: number; quota: number } | null } = { used: 0, budget: BUDGET, state: "ok", quota };
const subs = new Set<() => void>();

try {
  const q = new URLSearchParams(location.search).get("memtest");
  if (q === "high") forced = BUDGET * 0.9;
  if (q === "near") forced = BUDGET * 0.7;
} catch {}

function recompute() {
  const used = openBytes + decodedFloor + forced;
  const r = used / BUDGET;
  const state: MemState = r > 0.85 ? "high" : r >= 0.6 ? "near" : "ok";
  snapshot = { used, budget: BUDGET, state, quota };
  subs.forEach((f) => f());
}

export function setOpenBookBytes(n: number) { openBytes = n; recompute(); }
export function setVisibleDecoded(n: number) { decodedFloor = n; recompute(); }
export function releaseVisible() { decodedFloor = 0; recompute(); }
export function closeAll() { openBytes = 0; decodedFloor = 0; recompute(); }
export const memState = () => snapshot.state;

export async function refreshQuota() {
  try {
    const e = await navigator.storage?.estimate?.();
    if (e) { quota = { usage: e.usage || 0, quota: e.quota || 0 }; recompute(); }
  } catch {}
}

export function useMemory() {
  return useSyncExternalStore((f) => { subs.add(f); return () => subs.delete(f); }, () => snapshot);
}
