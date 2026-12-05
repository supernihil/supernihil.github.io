// Edits are small patches on the plain-JSON project. Every patch knows its own inverse, computed
// when it is applied, so undo never needs to replay history from the start.
//
// A path addresses into the project. Array elements with an `id` are addressed by "#<id>" rather than by
// index, so a patch still finds its target after other patches moved things around.

export type Seg = string | number;
export type Path = Seg[];

export type Op =
  | { t: "set"; path: Path; value: unknown } // value undefined = delete key
  | { t: "ins"; path: Path; index: number; value: unknown } // insert into the array at path
  | { t: "del"; path: Path; index: number } // remove from the array at path
  | { t: "mov"; path: Path; from: number; to: number } // move within the array at path
  | { t: "batch"; ops: Op[] };

const clone = <T>(v: T): T => (v === undefined ? v : structuredClone(v));

function resolveSeg(parent: any, seg: Seg): Seg {
  if (typeof seg === "string" && seg.startsWith("#") && Array.isArray(parent)) {
    const i = parent.findIndex((x: any) => x && x.id === seg.slice(1));
    if (i < 0) throw new Error(`no element ${seg}`);
    return i;
  }
  return seg;
}

/** walk to the container at path, copying every object on the way (copy-on-write; untouched branches are shared) */
function cow(root: any, path: Path): { root: any; node: any } {
  const nroot = Array.isArray(root) ? root.slice() : { ...root };
  let node = nroot;
  for (const seg of path) {
    const k = resolveSeg(node, seg) as any;
    const child = node[k];
    if (child === null || typeof child !== "object") throw new Error(`bad path at ${String(seg)}`);
    node[k] = Array.isArray(child) ? child.slice() : { ...child };
    node = node[k];
  }
  return { root: nroot, node };
}

export function get(root: any, path: Path): any {
  let node = root;
  for (const seg of path) {
    if (node == null) return undefined;
    node = node[resolveSeg(node, seg) as any];
  }
  return node;
}

/** apply an op, returning the new state and the op that undoes it. The input state is not mutated. */
export function apply<S>(state: S, op: Op): { state: S; inverse: Op } {
  switch (op.t) {
    case "set": {
      const parent = op.path.slice(0, -1);
      const last = op.path[op.path.length - 1];
      const { root, node } = cow(state, parent);
      const k = resolveSeg(node, last) as any;
      const old = clone(node[k]);
      if (op.value === undefined) {
        if (Array.isArray(node)) throw new Error("use del for arrays");
        delete node[k];
      } else node[k] = clone(op.value);
      return { state: root, inverse: { t: "set", path: op.path, value: old } };
    }
    case "ins": {
      const { root, node } = cow(state, op.path);
      if (!Array.isArray(node)) throw new Error("ins on non-array");
      const i = Math.max(0, Math.min(node.length, op.index));
      node.splice(i, 0, clone(op.value));
      return { state: root, inverse: { t: "del", path: op.path, index: i } };
    }
    case "del": {
      const { root, node } = cow(state, op.path);
      if (!Array.isArray(node) || op.index < 0 || op.index >= node.length) throw new Error("del out of range");
      const [old] = node.splice(op.index, 1);
      return { state: root, inverse: { t: "ins", path: op.path, index: op.index, value: old } };
    }
    case "mov": {
      const { root, node } = cow(state, op.path);
      if (!Array.isArray(node)) throw new Error("mov on non-array");
      const [x] = node.splice(op.from, 1);
      node.splice(op.to, 0, x);
      return { state: root, inverse: { t: "mov", path: op.path, from: op.to, to: op.from } };
    }
    case "batch": {
      let s = state;
      const inv: Op[] = [];
      for (const o of op.ops) {
        const r = apply(s, o);
        s = r.state;
        inv.unshift(r.inverse);
      }
      return { state: s, inverse: { t: "batch", ops: inv } };
    }
  }
}

// small helpers that build ops
export const set = (path: Path, value: unknown): Op => ({ t: "set", path, value });
export const ins = (path: Path, index: number, value: unknown): Op => ({ t: "ins", path, index, value });
export const del = (path: Path, index: number): Op => ({ t: "del", path, index });
export const mov = (path: Path, from: number, to: number): Op => ({ t: "mov", path, from, to });
export const batch = (...ops: Op[]): Op => ({ t: "batch", ops });

/** every OPFS path a value mentions (fields named file, bg or plateMedian). Used by vacuum. */
export function filesIn(v: unknown, out = new Set<string>()): Set<string> {
  if (Array.isArray(v)) for (const x of v) filesIn(x, out);
  else if (v && typeof v === "object") {
    for (const [k, x] of Object.entries(v)) {
      if ((k === "file" || k === "bg" || k === "plateMedian") && typeof x === "string") out.add(x);
      else if (typeof x === "object") filesIn(x, out);
    }
  }
  return out;
}
