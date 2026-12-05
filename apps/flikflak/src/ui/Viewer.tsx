// The picture: one canvas, drawn by the preview worker. Guides and the selection frame of the chosen layer sit
// on top of the picture (never on top of buttons). Layers are moved by dragging, scaled and turned with the
// corner handle or two fingers.
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { preview } from "../render/preview";
import { cameraLength, resolveFrame, type RenderNode, type ResolveOpts } from "../model/resolve";
import { findClip, select, updateClip, useStore } from "../state/store";
import { rasterShape, rasterText } from "../render/raster";
import type { Camera } from "../capture/camera";
import { useT } from "../i18n";

export interface ViewerProps {
  camera: Camera | null; // live view when set (shoot mode)
  pick?: ((rgb: string) => void) | null; // colour picking (chroma key)
}

/** the box a node covers, in viewer pixels, before rotation */
function nodeBox(n: RenderNode): { w: number; h: number } | null {
  const s = n.source;
  if (s.kind === "text") { const c = rasterText(s, n.scale); return { w: c.width - 8, h: c.height - 8 }; }
  if (s.kind === "shape") { const c = rasterShape(s, n.scale); return { w: c.width - 8, h: c.height - 8 }; }
  if ("w" in s && typeof s.w === "number" && "h" in s) return { w: s.w * n.scale, h: (s as any).h * n.scale };
  return null;
}

export function Viewer({ camera, pick }: ViewerProps) {
  const t = useT();
  const project = useStore((s) => s.project)!;
  const time = useStore((s) => s.t);
  const mode = useStore((s) => s.mode);
  const selected = useStore((s) => s.selected);
  const prefs = useStore((s) => s.prefs);
  const showOriginal = useStore((s) => s.showOriginal);
  const playing = useStore((s) => s.playing);
  const wrap = useRef<HTMLDivElement>(null);
  const vbox = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [box, setBox] = useState({ w: 0, h: 0 });
  const dpr = Math.min(2, devicePixelRatio || 1);

  // fit the picture into the space we have
  useLayoutEffect(() => {
    const el = wrap.current!;
    const ro = new ResizeObserver(() => {
      // clientWidth includes the padding: the picture fits inside it
      const cs = getComputedStyle(el);
      const W = el.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
      const H = el.clientHeight - parseFloat(cs.paddingTop) - parseFloat(cs.paddingBottom);
      const k = Math.min(W / project.width, H / project.height);
      setBox({ w: Math.max(1, Math.floor(project.width * k)), h: Math.max(1, Math.floor(project.height * k)) });
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [project.width, project.height]);

  useEffect(() => { if (canvas.current) preview.attach(canvas.current); }, []);

  const keyed = project.tracks.some((tr) => tr.type === "camera" && tr.keyed);
  const opts = (live: boolean): ResolveOpts => {
    const k = Math.min(1, (box.w * dpr) / project.width, 1280 / Math.max(project.width, project.height));
    return {
      width: Math.max(2, Math.round(project.width * k)), height: Math.max(2, Math.round(project.height * k)), quality: "preview", live, liveSize: live && camera ? camera.size : undefined,
      onion: (live || (mode === "shoot" && !playing)) && prefs.onion > 0 ? { count: prefs.onion, opacity: prefs.onionOpacity, decay: 0.45 } : undefined,
      noMatte: showOriginal,
    };
  };

  // still pictures: redraw when anything changes
  useEffect(() => {
    if (!box.w || (camera && mode === "shoot")) return;
    preview.setProject(project);
    preview.render(time, opts(false));
  }, [project, time, box.w, box.h, mode, showOriginal, camera, prefs.onion, prefs.onionOpacity, playing]);

  // The camera's <video> has to be in the page and on screen: phone browsers stop decoding video they think
  // nobody can see, and then every grab returns the same old picture. It sits under the (opaque) canvas.
  useEffect(() => {
    const host = vbox.current;
    if (!camera || !host) return;
    const v = camera.video;
    v.className = "viewer-video";
    v.setAttribute("aria-hidden", "true");
    host.prepend(v);
    v.play().catch(() => {});
    return () => { if (camera.stream) camera.park(); else v.remove(); };
  }, [camera]);

  // live view: feed camera pictures and redraw as fast as the worker keeps up (≤ 30 fps)
  useEffect(() => {
    if (!camera || mode !== "shoot" || !box.w) return;
    let stop = false;
    let last = 0;
    preview.setProject(project);
    const loop = async (now: number) => {
      if (stop) return;
      if (now - last >= 33) {
        last = now;
        const p = useStore.getState().project!;
        preview.setProject(p);
        if (await preview.live(camera.video, keyed && !useStore.getState().showOriginal)) preview.render(cameraLength(p), opts(true));
      }
      requestAnimationFrame(loop);
    };
    requestAnimationFrame(loop);
    return () => { stop = true; };
  }, [camera, mode, box.w, box.h, keyed, prefs.onion, prefs.onionOpacity, showOriginal]);

  // ---- selection frame and direct manipulation ----
  const sel = mode === "draw" || mode === "sound" ? findClip(project, selected) : null;
  const viewOpts: ResolveOpts = { width: box.w, height: box.h, quality: "preview" };
  const nodes = box.w ? resolveFrame(project, time, viewOpts) : [];
  const selNode = sel ? nodes.find((n) => !n.onion && n.key.endsWith(":" + sel.clip.id)) : undefined;
  const selBox = selNode ? nodeBox(selNode) : null;
  const k = box.w / project.width; // project px → viewer px
  const gesture = useRef<{ id: string; mode: "move" | "turn"; x0: number; y0: number; tx: number; ty: number; scale: number; rot: number; cx: number; cy: number; d0: number; a0: number } | null>(null);
  const pointers = useRef(new Map<number, { x: number; y: number }>());

  const local = (e: React.PointerEvent) => {
    const r = wrap.current!.querySelector(".viewer-box")!.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };

  const onDown = (e: React.PointerEvent) => {
    const p = local(e);
    if (pick) { pickAt(p.x, p.y); return; }
    if (mode !== "draw") return;
    pointers.current.set(e.pointerId, p);
    // tap on a layer selects it (topmost first)
    const hit = [...nodes].reverse().find((n) => {
      if (n.fill || n.onion || n.source.kind === "image" && n.key.startsWith("f:")) return false;
      const b = nodeBox(n);
      if (!b) return false;
      const a = (-n.rot * Math.PI) / 180, dx = p.x - n.cx, dy = p.y - n.cy;
      const lx = dx * Math.cos(a) - dy * Math.sin(a), ly = dx * Math.sin(a) + dy * Math.cos(a);
      return Math.abs(lx) <= b.w / 2 + 10 && Math.abs(ly) <= b.h / 2 + 10;
    });
    const clip = hit ? project.tracks.flatMap((tr) => tr.clips).find((c) => hit.key.endsWith(":" + c.id)) : undefined;
    if (!clip) { if (pointers.current.size === 1) select(null); return; }
    if (clip.id !== selected) select(clip.id);
    (e.target as Element).setPointerCapture?.(e.pointerId);
    const n = hit!;
    gesture.current = { id: clip.id, mode: "move", x0: p.x, y0: p.y, tx: clip.transform.x, ty: clip.transform.y, scale: clip.transform.scale, rot: clip.transform.rot, cx: n.cx, cy: n.cy, d0: 0, a0: 0 };
  };
  const onHandleDown = (e: React.PointerEvent) => {
    e.stopPropagation();
    if (!sel || !selNode) return;
    const p = local(e);
    (e.target as Element).setPointerCapture?.(e.pointerId);
    gesture.current = { id: sel.clip.id, mode: "turn", x0: p.x, y0: p.y, tx: sel.clip.transform.x, ty: sel.clip.transform.y, scale: sel.clip.transform.scale, rot: sel.clip.transform.rot, cx: selNode.cx, cy: selNode.cy, d0: Math.hypot(p.x - selNode.cx, p.y - selNode.cy), a0: Math.atan2(p.y - selNode.cy, p.x - selNode.cx) };
  };
  const onMove = (e: React.PointerEvent) => {
    const g = gesture.current;
    if (!g) return;
    const p = local(e);
    if (pointers.current.has(e.pointerId)) pointers.current.set(e.pointerId, p);
    const clip = findClip(useStore.getState().project!, g.id)?.clip;
    if (!clip) return;
    if (pointers.current.size === 2 && g.mode === "move") {
      // two fingers: pinch to scale, twist to turn
      const [a, b] = [...pointers.current.values()];
      const d = Math.hypot(a.x - b.x, a.y - b.y), ang = Math.atan2(b.y - a.y, b.x - a.x);
      if (!g.d0) { g.d0 = d; g.a0 = ang; return; }
      updateClip(g.id, { transform: { ...clip.transform, scale: clamp(g.scale * (d / g.d0)), rot: g.rot + ((ang - g.a0) * 180) / Math.PI } }, "transform", "tf:" + g.id);
      return;
    }
    if (g.mode === "move") {
      updateClip(g.id, { transform: { ...clip.transform, x: Math.round(g.tx + (p.x - g.x0) / k), y: Math.round(g.ty + (p.y - g.y0) / k) } }, "move", "mv:" + g.id);
    } else {
      const d = Math.hypot(p.x - g.cx, p.y - g.cy), a = Math.atan2(p.y - g.cy, p.x - g.cx);
      let rot = g.rot + ((a - g.a0) * 180) / Math.PI;
      if (Math.abs(((rot % 90) + 90) % 90) < 4 || Math.abs(((rot % 90) + 90) % 90) > 86) rot = Math.round(rot / 90) * 90; // snap to straight
      updateClip(g.id, { transform: { ...clip.transform, scale: clamp(g.scale * (d / Math.max(1, g.d0))), rot } }, "transform", "tf:" + g.id);
    }
  };
  const onUp = (e: React.PointerEvent) => {
    pointers.current.delete(e.pointerId);
    if (pointers.current.size < 2 && gesture.current) gesture.current.d0 = gesture.current.mode === "turn" ? gesture.current.d0 : 0;
    if (!pointers.current.size) gesture.current = null;
  };

  // colour picking: read the pixel from the current frame's proxy
  async function pickAt(x: number, y: number) {
    const cam = project.tracks.find((tr) => tr.type === "camera");
    const n = resolveFrame(project, time, { ...viewOpts, noMatte: true }).find((m) => m.source.kind === "image" && m.key.startsWith("f:"));
    if (!n || !cam || n.source.kind !== "image") return;
    const { readFile } = await import("../storage/opfs-core");
    const f = await readFile(n.source.file);
    if (!f) return;
    const bmp = await createImageBitmap(f);
    const sx = ((x - n.cx) / (n.source.w * n.scale) + 0.5) * bmp.width, sy = ((y - n.cy) / (n.source.h * n.scale) + 0.5) * bmp.height;
    const c = new OffscreenCanvas(5, 5);
    const g = c.getContext("2d")!;
    g.drawImage(bmp, Math.round(sx) - 2, Math.round(sy) - 2, 5, 5, 0, 0, 5, 5);
    bmp.close();
    const d = g.getImageData(0, 0, 5, 5).data;
    let r = 0, gg = 0, b = 0;
    for (let i = 0; i < d.length; i += 4) { r += d[i]; gg += d[i + 1]; b += d[i + 2]; }
    const hex = "#" + [r, gg, b].map((v) => Math.round(v / 25).toString(16).padStart(2, "0")).join("");
    pick?.(hex);
  }

  const G = prefs.guides;
  return (
    <div className={`viewer ${pick ? "picking" : ""}`} ref={wrap}>
      <div className="viewer-box" ref={vbox} style={{ width: box.w, height: box.h }} onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp}>
        <canvas ref={canvas} className="viewer-canvas" aria-label={t("viewer.label")} role="img" />
        {mode === "shoot" && (G.thirds || G.centre || G.safe) && (
          <svg className="guides" viewBox={`0 0 ${box.w} ${box.h}`} aria-hidden>
            {G.thirds && [1, 2].map((i) => <g key={i}><line x1={(box.w * i) / 3} y1={0} x2={(box.w * i) / 3} y2={box.h} /><line x1={0} y1={(box.h * i) / 3} x2={box.w} y2={(box.h * i) / 3} /></g>)}
            {G.centre && <g><line x1={box.w / 2 - 14} y1={box.h / 2} x2={box.w / 2 + 14} y2={box.h / 2} /><line x1={box.w / 2} y1={box.h / 2 - 14} x2={box.w / 2} y2={box.h / 2 + 14} /></g>}
            {G.safe && <rect x={box.w * 0.05} y={box.h * 0.05} width={box.w * 0.9} height={box.h * 0.9} className="safe" />}
          </svg>
        )}
        {selNode && selBox && mode === "draw" && (
          <div className="sel-frame" style={{ left: selNode.cx, top: selNode.cy, width: selBox.w + 12, height: selBox.h + 12, transform: `translate(-50%, -50%) rotate(${selNode.rot}deg)` }}>
            <span className="sel-handle" onPointerDown={onHandleDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp} role="slider" aria-label={t("viewer.handle")} aria-valuenow={Math.round(sel!.clip.transform.scale * 100)} tabIndex={-1} />
          </div>
        )}
      </div>
    </div>
  );
}

const clamp = (s: number) => Math.max(0.05, Math.min(20, s));
