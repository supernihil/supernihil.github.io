// Things on top of the film: text, speech bubbles, shapes, pictures and video. Tap one in the picture to
// choose it; drag to move, the corner handle (or two fingers) to size and turn it.
import { useRef } from "react";
import { useT } from "../../i18n";
import { addClip, commit, deleteClip, findClip, moveTrack, select, updateClip, updateTrack, useStore } from "../../state/store";
import { ins } from "../../model/ops";
import type { Blend, Clip, ShapeKind } from "../../model/types";
import { storage, P } from "../../storage/storage";
import { uid } from "../../lib/id";
import { probeVideo } from "../../render/video";
import { Btn, Group, Seg, Slider, Stepper, Swatches, Toggle, toast } from "../kit";

const FONTS = [
  { value: "round", label: "Aa" },
  { value: "hand", label: "Aa" },
  { value: "comic", label: "AA" },
  { value: "mono", label: "Aa" },
] as const;
const FONT_FAMILY: Record<string, string> = { round: "Nunito, sans-serif", hand: '"Patrick Hand", cursive', comic: "Bangers, Impact, sans-serif", mono: "ui-monospace, monospace" };

/** new things last two seconds from the playhead (a film shorter than that grows to fit) */
function defaultLen() {
  return useStore.getState().project!.fps * 2;
}

export async function importImage(file: File) {
  const p = useStore.getState().project!;
  const id = uid();
  const ext = (file.name.split(".").pop() || "png").toLowerCase().replace(/[^a-z0-9]/g, "") || "png";
  const bmp = await createImageBitmap(file);
  const w = bmp.width, h = bmp.height;
  bmp.close();
  const path = P.layer(p.id, id, ext);
  await storage.write(path, file);
  commit(ins(["assets"], p.assets.length, { id, kind: "image", name: file.name, file: path, mime: file.type, w, h }), "import picture");
  return { id, w, h };
}

export async function importVideo(file: File) {
  const p = useStore.getState().project!;
  const buf = await file.arrayBuffer();
  const info = await probeVideo(buf);
  if (!info) throw new Error("video");
  const id = uid();
  const path = P.layer(p.id, id, file.name.toLowerCase().endsWith(".mov") ? "mov" : "mp4");
  await storage.write(path, buf);
  commit(ins(["assets"], p.assets.length, { id, kind: "video", name: file.name, file: path, mime: file.type || "video/mp4", w: info.w, h: info.h, duration: info.duration, fps: info.fps }), "import video");
  return { id, ...info };
}

export function DrawBar() {
  const t = useT();
  const p = useStore((s) => s.project)!;
  const selected = useStore((s) => s.selected);
  const found = findClip(p, selected);
  const img = useRef<HTMLInputElement>(null);
  const vid = useRef<HTMLInputElement>(null);
  const addText = (box?: ShapeKind) => addClip("text", { kind: "text", text: box ? t("draw.bubbleText") : t("draw.text"), font: box ? "hand" : "comic", size: box ? 96 : 150, color: box ? "#1d1b2f" : "#ffffff", outline: box ? undefined : "#1d1b2f", box, fill: box ? "#ffffff" : undefined }, defaultLen(), {}, "text");
  const addShape = (shape: ShapeKind, fill: string) => addClip("text", { kind: "shape", shape, w: 260, h: 260, fill, stroke: "#1d1b2f" }, defaultLen(), {}, "shape");

  if (found && found.track.type !== "camera" && found.track.type !== "audio") {
    const c = found.clip;
    return (
      <div className="bar-row">
        {c.src.kind === "text" ? (
          <textarea className="text-input inline" rows={1} value={c.src.text} aria-label={t("draw.write")} placeholder={t("draw.write")}
            onChange={(e) => updateClip(c.id, { src: { ...(c.src as any), text: e.target.value } }, "text", "txt:" + c.id)} />
        ) : <span className="bar-title">{t("track." + found.track.type)}</span>}
        <Btn icon="up" label={t("draw.forward")} iconOnly small onClick={() => moveTrack(found.track.id, 1)} />
        <Btn icon="down" label={t("draw.backward")} iconOnly small onClick={() => moveTrack(found.track.id, -1)} />
        <Btn icon="trash" label={t("draw.delete")} iconOnly small tone="danger" onClick={() => deleteClip(c.id)} />
        <Btn icon="check" label={t("done")} iconOnly small onClick={() => select(null)} />
      </div>
    );
  }
  return (
    <div className="bar-row scroll" role="toolbar" aria-label={t("draw.add")}>
      <Btn icon="text" label={t("draw.addText")} onClick={() => addText()} />
      <Btn icon="bubble" label={t("draw.speech")} onClick={() => addText("speech")} />
      <Btn icon="thought" label={t("draw.thought")} onClick={() => addText("thought")} />
      <Btn icon="shout" label={t("draw.shout")} onClick={() => addText("shout")} />
      <Btn icon="star" label={t("draw.star")} onClick={() => addShape("star", "#ffd400")} />
      <Btn icon="heart" label={t("draw.heart")} onClick={() => addShape("heart", "#ff3d2e")} />
      <Btn icon="image" label={t("draw.picture")} onClick={() => img.current?.click()} />
      <Btn icon="video" label={t("draw.video")} onClick={() => vid.current?.click()} />
      <input ref={img} type="file" accept="image/*" hidden onChange={async (e) => {
        const f = e.target.files?.[0]; e.target.value = "";
        if (!f) return;
        try { const a = await importImage(f); addClip("image", { kind: "asset", id: a.id }, defaultLen(), { transform: { x: 0, y: 0, scale: 0.5, rot: 0 } }, f.name); }
        catch { toast(t("draw.badPicture")); }
      }} />
      <input ref={vid} type="file" accept="video/mp4,video/quicktime,.mp4,.mov,.m4v" hidden onChange={async (e) => {
        const f = e.target.files?.[0]; e.target.value = "";
        if (!f) return;
        try {
          const a = await importVideo(f);
          const fps = useStore.getState().project!.fps;
          addClip("overlay-video", { kind: "asset", id: a.id }, Math.max(1, Math.round(a.duration * fps)), {}, f.name);
        } catch { toast(t("draw.badVideo")); }
      }} />
    </div>
  );
}

export function DrawSettings() {
  const t = useT();
  const p = useStore((s) => s.project)!;
  const selected = useStore((s) => s.selected);
  const found = findClip(p, selected);
  if (!found || found.track.type === "camera" || found.track.type === "audio") return <p className="note">{t("draw.pick")}</p>;
  const { clip: c, track } = found;
  const up = (x: Partial<Clip>, key: string) => updateClip(c.id, x, key, key + ":" + c.id);
  const s = c.src;
  const asset = s.kind === "asset" ? p.assets.find((a) => a.id === s.id) : undefined;
  return (
    <div className="settings">
      {s.kind === "text" && (
        <Group title={t("draw.letters")}>
          <div className="seg" role="radiogroup" aria-label={t("draw.font")}>
            {FONTS.map((f) => <button key={f.value} type="button" role="radio" aria-checked={s.font === f.value} className={s.font === f.value ? "on" : ""} style={{ fontFamily: FONT_FAMILY[f.value] }} onClick={() => up({ src: { ...s, font: f.value } }, "font")}>{f.label}</button>)}
          </div>
          <Slider label={t("draw.size")} value={s.size} min={20} max={300} onChange={(v) => up({ src: { ...s, size: v } }, "size")} />
          <Swatches label={t("draw.color")} value={s.color} onChange={(v) => v && up({ src: { ...s, color: v } }, "color")} />
          {!s.box && <Toggle label={t("draw.outline")} value={!!s.outline} onChange={(v) => up({ src: { ...s, outline: v ? "#1d1b2f" : undefined } }, "outline")} />}
          {s.box && <Swatches label={t("draw.fill")} value={s.fill} onChange={(v) => v && up({ src: { ...s, fill: v } }, "fill")} />}
        </Group>
      )}
      {s.kind === "shape" && (
        <Group title={t("draw.shape")}>
          <Swatches label={t("draw.fill")} value={s.fill} onChange={(v) => v && up({ src: { ...s, fill: v } }, "fill")} />
          <Toggle label={t("draw.outline")} value={!!s.stroke} onChange={(v) => up({ src: { ...s, stroke: v ? "#1d1b2f" : undefined } }, "stroke")} />
        </Group>
      )}
      {asset?.kind === "video" && (
        <Group title={t("draw.video")}>
          <Seg label={t("draw.speed")} value={c.speed} onChange={(v) => up({ speed: v }, "speed")} options={[0.5, 1, 2].map((v) => ({ value: v, label: `${v}×` }))} />
          <Toggle label={t("draw.loop")} value={!!c.loop} onChange={(v) => up({ loop: v }, "loop")} />
          <Toggle label={t("draw.freeze")} value={c.freeze !== undefined} onChange={(v) => up({ freeze: v ? c.offset : undefined }, "freeze")} />
        </Group>
      )}
      <Group title={t("draw.look")}>
        <Slider label={t("draw.opacity")} value={Math.round(c.opacity * 100)} min={5} max={100} onChange={(v) => up({ opacity: v / 100 }, "opacity")} format={(v) => `${v}%`} />
        <Seg<Blend> label={t("draw.blend")} value={track.blend === "over" ? "normal" : track.blend} onChange={(v) => updateTrack(track.id, { blend: v }, "blend")}
          options={(["normal", "screen", "multiply", "add"] as Blend[]).map((v) => ({ value: v, label: t("blend." + v) }))} />
        <Btn icon="flip" label={t("draw.flip")} onClick={() => up({ transform: { ...c.transform, flipX: !c.transform.flipX } }, "flip")} />
        <Btn icon="rotate" label={t("draw.reset")} onClick={() => up({ transform: { x: 0, y: 0, scale: 1, rot: 0 } }, "reset")} />
      </Group>
      <Group title={t("draw.time")}>
        <Toggle label={t("draw.whole")} value={c.len <= 0} onChange={(v) => up({ len: v ? 0 : defaultLen(), start: v ? 0 : useStore.getState().t }, "len")} />
        {c.len > 0 && <Stepper label={t("draw.frames")} value={c.len} min={1} max={9999} onChange={(v) => up({ len: v }, "len")} />}
      </Group>
    </div>
  );
}
