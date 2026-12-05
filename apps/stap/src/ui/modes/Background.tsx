// Cutting the figure out of the set, and what goes behind it.
import { useEffect, useRef, useState } from "react";
import { useT } from "../../i18n";
import { setMatte, setMatteParams, updateClip, updateTrack, useStore } from "../../state/store";
import type { MatteSource, Project } from "../../model/types";
import { matteSourceOf } from "../../model/resolve";
import { preview } from "../../render/preview";
import { Btn, Group, Seg, Slider, Swatches, Toggle, toast, Progress } from "../kit";
import { importImage, importVideo } from "./Draw";
import { autoDecide } from "./Shoot";

const bgTrack = (p: Project) => p.tracks.find((t) => t.type === "background");
const camTrack = (p: Project) => p.tracks.find((t) => t.type === "camera");

export function BackgroundBar({ setPick, picking }: { setPick: (f: ((c: string) => void) | null) => void; picking: boolean }) {
  const t = useT();
  const p = useStore((s) => s.project)!;
  const cam = camTrack(p);
  const bg = bgTrack(p);
  const keyed = !!cam?.keyed;
  const src = matteSourceOf(p);
  const img = useRef<HTMLInputElement>(null);
  const vid = useRef<HTMLInputElement>(null);
  const bgClip = bg?.clips[0];
  const kind = bgClip?.src.kind === "asset" ? (p.assets.find((a) => a.id === (bgClip.src as any).id)?.kind || "image") : bgClip?.src.kind;
  const setBg = (src: any) => { if (bgClip) updateClip(bgClip.id, { src, transform: { x: 0, y: 0, scale: 1, rot: 0 } }, "background"); if (bg?.hidden) updateTrack(bg.id, { hidden: false }); };

  const toggle = async (v: boolean) => {
    if (!cam) return;
    updateTrack(cam.id, { keyed: v }, "cut out");
    if (v && p.matte.mode === "auto" && !p.matte.decided) {
      const d = await autoDecide();
      if (d) toast(t("bg.auto." + d.source));
    }
  };
  return (
    <div className="bar-col">
      <div className="bar-row scroll">
        <Toggle label={t("bg.cutout")} icon="cut" value={keyed} onChange={toggle} />
        {keyed && (
          <Seg<"auto" | MatteSource> label={t("bg.method")} value={p.matte.mode === "off" ? "auto" : p.matte.mode} onChange={(v) => setMatte({ mode: v })}
            options={[{ value: "auto", label: t("bg.m.auto"), icon: "wand" }, { value: "plate", label: t("bg.m.plate"), icon: "plate" }, { value: "chroma", label: t("bg.m.chroma"), icon: "pipette" }, { value: "ml", label: t("bg.m.ml"), icon: "sparkle" }]} />
        )}
      </div>
      {keyed && p.matte.mode === "auto" && p.matte.decided && <p className="bar-note">{t("bg.decided", { m: t("bg.m." + p.matte.decided.source) })}</p>}
      {keyed && src === "plate" && !p.plates.length && <p className="bar-note warn">{t("bg.needPlate")}</p>}
      {keyed && src === "chroma" && (
        <div className="bar-row">
          <span className="key-chip" style={{ background: p.matte.params.keyColor }} aria-hidden />
          <Btn icon="pipette" label={picking ? t("bg.pickNow") : t("bg.pick")} active={picking} onClick={() => setPick(picking ? null : () => (c: string) => { setMatteParams({ keyColor: c }); setPick(null); })} />
        </div>
      )}
      {keyed && (
        <div className="bar-row scroll" role="radiogroup" aria-label={t("bg.behind")}>
          <span className="bar-title">{t("bg.behind")}</span>
          <Btn icon="bg" label={t("bg.color")} active={kind === "solid"} onClick={() => setBg({ kind: "solid", color: kind === "solid" ? (bgClip!.src as any).color : "#7ad7ff" })} />
          <Btn icon="sparkle" label={t("bg.gradient")} active={kind === "gradient"} onClick={() => setBg({ kind: "gradient", a: "#ffd26f", b: "#ff5fa2", angle: 90 })} />
          <Btn icon="image" label={t("bg.picture")} active={kind === "image"} onClick={() => img.current?.click()} />
          <Btn icon="video" label={t("bg.video")} active={kind === "video"} onClick={() => vid.current?.click()} />
          <Btn icon="camera" label={t("bg.cam2")} active={kind === "cam2"} onClick={() => { setBg({ kind: "cam2" }); if (!useStore.getState().prefs.cam2Id) toast(t("bg.cam2Help")); }} />
          <Btn icon="plate" label={t("bg.plate")} active={kind === "plate"} disabled={!p.plates.length} onClick={() => setBg({ kind: "plate" })} />
        </div>
      )}
      <input ref={img} type="file" accept="image/*" hidden onChange={async (e) => {
        const f = e.target.files?.[0]; e.target.value = "";
        if (!f) return;
        try { const a = await importImage(f); setBg({ kind: "asset", id: a.id }); } catch { toast(t("draw.badPicture")); }
      }} />
      <input ref={vid} type="file" accept="video/mp4,video/quicktime,.mp4,.mov,.m4v" hidden onChange={async (e) => {
        const f = e.target.files?.[0]; e.target.value = "";
        if (!f) return;
        try { const a = await importVideo(f); setBg({ kind: "asset", id: a.id }); if (bgClip) updateClip(bgClip.id, { loop: true }, "loop"); } catch { toast(t("draw.badVideo")); }
      }} />
    </div>
  );
}

function ModelLoader() {
  const t = useT();
  const model = useStore((s) => s.project!.matte.params.model);
  const [p, setP] = useState<number | null>(null);
  const [backend, setBackend] = useState<string | null>(null);
  useEffect(() => { preview.onModel = (x) => setP(x < 1 ? x : null); return () => { preview.onModel = undefined; }; }, []);
  return (
    <>
      <Btn icon="download" label={t("bg.loadModel")} onClick={async () => { try { setBackend(await preview.warmModel(model)); } catch { toast(t("bg.modelFailed")); } }} />
      {p !== null && <Progress value={p} label={t("bg.loadModel")} />}
      {backend && <p className="note small">{t("bg.backend", { b: backend === "webgpu" ? "WebGPU" : "WASM" })}</p>}
    </>
  );
}

export function BackgroundSettings() {
  const t = useT();
  const p = useStore((s) => s.project)!;
  const q = p.matte.params;
  const src = matteSourceOf(p);
  const bgClip = bgTrack(p)?.clips[0];
  const up = (x: Partial<typeof q>, key: string) => setMatteParams(x, key);
  return (
    <div className="settings">
      {bgClip?.src.kind === "solid" && (
        <Group title={t("bg.color")}>
          <Swatches label={t("bg.color")} value={bgClip.src.color} onChange={(c) => c && updateClip(bgClip.id, { src: { kind: "solid", color: c } }, "background", "bgc")} colors={["#ffffff", "#1d1b2f", "#7ad7ff", "#9ee493", "#ffd26f", "#ff9d7a", "#ff5fa2", "#b39cff", "#00b140", "#2d8cff"]} />
        </Group>
      )}
      {bgClip?.src.kind === "gradient" && (() => { const g = bgClip.src; return (
        <Group title={t("bg.gradient")}>
          <Swatches label={t("bg.top")} value={g.a} onChange={(c) => c && updateClip(bgClip.id, { src: { ...g, a: c } }, "background", "bga")} />
          <Swatches label={t("bg.bottom")} value={g.b} onChange={(c) => c && updateClip(bgClip.id, { src: { ...g, b: c } }, "background", "bgb")} />
          <Slider label={t("bg.angle")} value={g.angle} min={0} max={360} step={15} onChange={(v) => updateClip(bgClip.id, { src: { ...g, angle: v } }, "background", "bgang")} format={(v) => `${v}°`} />
        </Group>
      ); })()}
      {src === "chroma" && (
        <Group title={t("bg.m.chroma")}>
          <Swatches label={t("bg.keyColor")} value={q.keyColor} onChange={(c) => c && up({ keyColor: c }, "key")} colors={["#00b140", "#00ff00", "#0047bb", "#0000ff"]} />
          <Slider label={t("bg.tolerance")} value={Math.round(q.tolerance * 100)} min={2} max={50} onChange={(v) => up({ tolerance: v / 100 }, "tol")} />
          <Slider label={t("bg.softness")} value={Math.round(q.softness * 100)} min={0} max={40} onChange={(v) => up({ softness: v / 100 }, "soft")} />
          <Slider label={t("bg.despill")} value={Math.round(q.despill * 100)} min={0} max={100} onChange={(v) => up({ despill: v / 100 }, "despill")} format={(v) => `${v}%`} />
        </Group>
      )}
      {src === "plate" && (
        <Group title={t("bg.m.plate")}>
          <Slider label={t("bg.threshold")} value={Math.round(q.plateThreshold * 100)} min={1} max={40} onChange={(v) => up({ plateThreshold: v / 100 }, "pth")} />
          <Slider label={t("bg.softness")} value={Math.round(q.plateSoftness * 100)} min={0} max={40} onChange={(v) => up({ plateSoftness: v / 100 }, "psoft")} />
          <p className="note">{t("bg.plates", { n: p.plates.length })}{p.plateMedian ? " · " + t("bg.median") : ""}</p>
        </Group>
      )}
      {src === "ml" && (
        <Group title={t("bg.m.ml")}>
          <Seg label={t("bg.model")} value={q.model} onChange={(v) => up({ model: v }, "model")} options={[{ value: "fast", label: t("bg.fast") }, { value: "best", label: t("bg.best") }]} />
          <p className="note">{t("bg.mlHelp")}</p>
          <ModelLoader />
        </Group>
      )}
      {src && (
        <Group title={t("bg.edges")}>
          <Slider label={t("bg.erode")} value={q.erode} min={0} max={8} onChange={(v) => up({ erode: v }, "erode")} format={(v) => `${v}px`} />
          <Slider label={t("bg.feather")} value={q.feather} min={0} max={8} onChange={(v) => up({ feather: v }, "feather")} format={(v) => `${v}px`} />
          <Slider label={t("bg.lightWrap")} value={Math.round(q.lightWrap * 100)} min={0} max={100} onChange={(v) => up({ lightWrap: v / 100 }, "wrap")} format={(v) => `${v}%`} />
          <Toggle label={t("bg.refine")} value={q.refine} onChange={(v) => up({ refine: v }, "refine")} />
        </Group>
      )}
      {p.matte.decided && <p className="note small">{t("bg.why", { why: p.matte.decided.why })}</p>}
      {!src && <p className="note">{t("bg.off")}</p>}
    </div>
  );
}
