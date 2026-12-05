// The network side of a film with several cameras: a CORVAX peer per role, and a Wire around each DataChannel.
// CORVAX is loaded only when someone pairs a camera, so a film with one camera never touches the network.
import type { CxChannel, Peer } from "@sloev/corvax";
import { parse, split, chunk, type Msg } from "./protocol";

let mod: Promise<typeof import("@sloev/corvax")> | null = null;
const corvax = () => (mod ??= import("@sloev/corvax"));

/** wall-clock milliseconds that never jump backwards within a page */
export const now = () => performance.timeOrigin + performance.now();

/**
 * A peer with an identity that survives reloads (`slot`: the film for a director, "camera" for a camera), so a
 * paired camera finds its director again without a new code. It keeps no links to strangers (mesh 0), relays
 * nothing for others and carries nobody's messages: a child's phone only talks to the devices of its own film.
 */
export async function makePeer(slot: string): Promise<Peer> {
  const { Peer } = await corvax();
  const key = `flikflak.seed.${slot}`;
  let seed: string | null = null;
  try { seed = localStorage.getItem(key); } catch {}
  const p = await Peer.create({ seed, mesh: 0, relayFor: false, carry: false });
  try { localStorage.setItem(key, p.seed); } catch {}
  return p;
}
export function forgetPeer(slot: string) { try { localStorage.removeItem(`flikflak.seed.${slot}`); } catch {} }

let ids = 1;
/** one DataChannel: JSON messages, and pictures in chunks with back-pressure */
export class Wire {
  onMsg: ((m: Msg) => void) | null = null;
  onBytes: ((b: ArrayBuffer) => void) | null = null;
  onClose: (() => void) | null = null;
  closed = false;
  constructor(public ch: CxChannel, public address: string) {
    ch.binaryType = "arraybuffer";
    ch.onmessage = (e) => {
      if (typeof e.data === "string") { const m = parse(e.data); if (m) this.onMsg?.(m); }
      else if (e.data instanceof ArrayBuffer) this.onBytes?.(e.data);
      else if (ArrayBuffer.isView(e.data)) this.onBytes?.(e.data.buffer.slice(e.data.byteOffset, e.data.byteOffset + e.data.byteLength) as ArrayBuffer);
    };
    ch.onclose = () => { if (this.closed) return; this.closed = true; this.onClose?.(); };
  }
  get open() { return !this.closed && this.ch.readyState === "open"; }
  send(m: Msg): boolean {
    if (!this.open) return false;
    try { this.ch.send(JSON.stringify(m)); return true; } catch { return false; }
  }
  /** wait until the channel has room: big pictures must not flood its buffer */
  private async room() {
    for (let i = 0; i < 500 && this.open && (this.ch.bufferedAmount || 0) > 1 << 20; i++) await new Promise((r) => setTimeout(r, 20));
  }
  /** send a picture: the announcement (with the transfer id and chunk count filled in), then its chunks */
  async sendBytes(head: (id: number, n: number) => Msg, bytes: Uint8Array): Promise<boolean> {
    const id = ids++;
    const parts = split(bytes);
    if (!this.send(head(id, parts.length))) return false;
    for (let i = 0; i < parts.length; i++) {
      await this.room();
      if (!this.open) return false;
      try { this.ch.send(chunk(id, i, parts[i])); } catch { return false; }
    }
    return true;
  }
  close() { if (this.closed) return; this.closed = true; try { this.ch.close(); } catch {} this.onClose?.(); }
}
