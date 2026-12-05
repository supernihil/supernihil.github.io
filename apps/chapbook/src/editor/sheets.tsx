import { useEffect, useState } from "react";
import { Icon } from "../ui/Icon";
import { cachedAssetMeta, rememberAsset } from "../assets";
import { getAsset, putAsset } from "../db";
import { deletePanel, GRID_PRESETS, presetPanels, splitPanel, type GridPreset } from "../comic";
import { FONTS } from "../fonts";
import { shapePath } from "../shapes";
import { useT } from "../i18n";
import type { Background, Block, FontKey, Page, ShapeKind } from "../types";
import { PAGE_SIZE } from "../types";
import { Btn, Field, Row, Sheet, Slider, SOFT, Swatches } from "../ui/kit";
import { align, deleteBlocks, duplicateBlocks, refreshClipping, reorder, setGroup } from "./ops";
import type { BookStore } from "./store";
import { COMIC_BORDER } from "../templates";

// ---- selected things ----------------------------------------------------------------------------
export function BlockSheet({ store, ids, onClose, setSelection, onEditText, onReplaceImage }: {
  store: BookStore; ids: string[]; onClose: () => void; setSelection: (ids: string[]) => void; onEditText: (id: string) => void; onReplaceImage: (id: string) => void;
}) {
  const t = useT();
  const blocks = store.doc.blocks.filter((b) => ids.includes(b.id));
  if (!blocks.length) return null;
  const b = blocks[0], one = blocks.length === 1;
  const s = b.styleJson;
  const set = (patch: Partial<Block["styleJson"]>, key = "style") => store.setBlocks(ids, (x) => ({ styleJson: { ...x.styleJson, ...patch } }), `${key}:${ids.join()}`);
  const locked = blocks.every((x) => x.styleJson.locked);
  const grouped = blocks.length > 1 && blocks.every((x) => x.styleJson.groupId && x.styleJson.groupId === b.styleJson.groupId);
  const hasText = b.type === "text" || (b.type === "shape" && b.contentJson.shape !== "line" && b.contentJson.shape !== "arrow");
  const title = one ? t(`block.${b.type === "shape" ? `shape.${b.contentJson.shape}` : b.type}`) : t("sel.many", { n: blocks.length });
  return (
    <Sheet title={title} onClose={onClose}>
      {one && hasText && <TextControls b={b} set={set} onEdit={() => onEditText(b.id)} />}
      {one && b.type === "shape" && (
        <>
          <Field label={t("prop.fill")}><Swatches label={t("prop.fill")} value={s.fill} none onChange={(c) => set({ fill: c || "transparent" })} colors={["#ffffff", ...SOFT.slice(2, 11), "#ffd400", "#1d1b2f"]} /></Field>
          <Field label={t("prop.line")}><Swatches label={t("prop.line")} value={s.stroke} none onChange={(c) => set({ stroke: c || undefined })} /></Field>
          <Slider label={t("prop.thickness")} value={s.strokeWidth ?? 4} min={0} max={24} onChange={(v) => set({ strokeWidth: v })} />
          {b.contentJson.shape === "rect" && <Slider label={t("prop.corners")} value={s.radius ?? 14} min={0} max={120} onChange={(v) => set({ radius: v })} />}
        </>
      )}
      {one && b.type === "image" && <ImageControls b={b} store={store} set={set} onReplace={() => onReplaceImage(b.id)} />}
      {one && b.type === "audio" && <AudioControls b={b} store={store} />}
      {one && b.type === "pen" && (
        <Field label={t("prop.color")}><Swatches label={t("prop.color")} value={b.contentJson.strokes?.[0]?.color} onChange={(c) => c && store.setBlocks(ids, (x) => ({ contentJson: { strokes: (x.contentJson.strokes || []).map((st) => ({ ...st, color: c })) } }), `pen:${b.id}`)} /></Field>
      )}

      <Slider label={t("prop.seeThrough")} value={Math.round((1 - (s.opacity ?? 1)) * 100)} min={0} max={90} unit="%" onChange={(v) => set({ opacity: 1 - v / 100 }, "opacity")} />
      <Field label={t("prop.link")}>
        <input type="url" inputMode="url" placeholder="https://" value={s.link || ""} onChange={(e) => set({ link: e.target.value.trim() || null }, "link")} />
      </Field>

      <h4>{t("sel.arrange")}</h4>
      <Row wrap>
        <Btn icon="alignL" label={t("align.left")} iconOnly onClick={() => align(store, ids, "l")} />
        <Btn icon="alignC" label={t("align.center")} iconOnly onClick={() => align(store, ids, "c")} />
        <Btn icon="alignR" label={t("align.right")} iconOnly onClick={() => align(store, ids, "r")} />
        <Btn icon="alignT" label={t("align.top")} iconOnly onClick={() => align(store, ids, "t")} />
        <Btn icon="alignM" label={t("align.middle")} iconOnly onClick={() => align(store, ids, "m")} />
        <Btn icon="alignB" label={t("align.bottom")} iconOnly onClick={() => align(store, ids, "b")} />
      </Row>
      <Row wrap>
        <Btn icon="up" label={t("z.front")} small onClick={() => reorder(store, ids, "front")} />
        <Btn icon="down" label={t("z.back")} small onClick={() => reorder(store, ids, "back")} />
        <Btn icon="up" label={t("z.up")} small iconOnly onClick={() => reorder(store, ids, "up")} />
        <Btn icon="down" label={t("z.down")} small iconOnly onClick={() => reorder(store, ids, "down")} />
      </Row>
      <Row wrap>
        {blocks.length > 1 && <Btn icon={grouped ? "ungroup" : "group"} label={grouped ? t("sel.ungroup") : t("sel.group")} onClick={() => setGroup(store, ids, !grouped)} />}
        <Btn icon={locked ? "unlock" : "lock"} label={locked ? t("sel.unlock") : t("sel.lock")} onClick={() => store.setBlocks(ids, (x) => ({ styleJson: { ...x.styleJson, locked: !locked } }))} />
        <Btn icon="copy" label={t("sel.duplicate")} onClick={() => setSelection(duplicateBlocks(store, ids))} />
        <Btn icon="trash" label={t("sel.delete")} tone="red" onClick={() => { deleteBlocks(store, ids); setSelection([]); }} />
      </Row>
    </Sheet>
  );
}

function TextControls({ b, set, onEdit }: { b: Block; set: (p: Partial<Block["styleJson"]>, k?: string) => void; onEdit: () => void }) {
  const t = useT();
  const s = b.styleJson;
  return (
    <>
      <Row><Btn icon="text" label={t("text.edit")} tone="purple" onClick={onEdit} /></Row>
      <div className="font-picker" role="radiogroup" aria-label={t("text.font")}>
        {(Object.keys(FONTS) as FontKey[]).map((k) => (
          <button key={k} role="radio" aria-checked={s.font === k} className={`font-opt ${s.font === k ? "on" : ""}`} style={{ fontFamily: FONTS[k].css }} onClick={() => set({ font: k })}>Aa</button>
        ))}
      </div>
      <Slider label={t("text.size")} value={s.size || 36} min={10} max={160} onChange={(v) => set({ size: v }, "size")} />
      <Row wrap>
        <Btn label={t("text.bold")} active={(s.weight || 400) >= 700} onClick={() => set({ weight: (s.weight || 400) >= 700 ? 400 : 900 })} className="b-bold" />
        <Btn label={t("text.italic")} active={!!s.italic} onClick={() => set({ italic: !s.italic })} className="b-italic" />
        <Btn icon="alignL" label={t("align.left")} iconOnly active={s.align === "left"} onClick={() => set({ align: "left" })} />
        <Btn icon="alignC" label={t("align.center")} iconOnly active={s.align === "center"} onClick={() => set({ align: "center" })} />
        <Btn icon="alignR" label={t("align.right")} iconOnly active={s.align === "right"} onClick={() => set({ align: "right" })} />
      </Row>
      <Field label={t("text.color")}><Swatches label={t("text.color")} value={s.color} onChange={(c) => c && set({ color: c })} /></Field>
      <Field label={t("text.highlight")}><Swatches label={t("text.highlight")} value={s.highlight} none colors={["#fff176", "#b9f6ca", "#80d8ff", "#ff9ecb", "#ffd180", "#ffffff"]} onChange={(c) => set({ highlight: c })} /></Field>
      <Field label={t("text.outline")}><Swatches label={t("text.outline")} value={s.outline} none colors={["#1d1b2f", "#ffffff", "#ff3d2e", "#2d8cff", "#ffd400"]} onChange={(c) => set({ outline: c })} /></Field>
    </>
  );
}

function ImageControls({ b, store, set, onReplace }: { b: Block; store: BookStore; set: (p: Partial<Block["styleJson"]>, k?: string) => void; onReplace: () => void }) {
  const t = useT();
  const s = b.styleJson, crop = b.contentJson.crop || { l: 0, t: 0, r: 0, b: 0 };
  const [alt, setAlt] = useState(cachedAssetMeta(b.contentJson.assetId || "")?.altText ?? "");
  useEffect(() => { if (b.contentJson.assetId) getAsset(b.contentJson.assetId).then((a) => a && setAlt(a.altText)); }, [b.contentJson.assetId]);
  const saveAlt = async (v: string) => {
    setAlt(v);
    const a = b.contentJson.assetId && (await getAsset(b.contentJson.assetId));
    if (a) { await putAsset({ ...a, altText: v }); rememberAsset({ ...a, altText: v }); }
  };
  const setCrop = (k: "l" | "t" | "r" | "b", v: number) => store.setBlocks([b.id], (x) => ({ contentJson: { ...x.contentJson, crop: { ...crop, [k]: v / 100 } } }), `crop:${b.id}`);
  const meta = cachedAssetMeta(b.contentJson.assetId || "");
  return (
    <>
      <Field label={t("image.alt")}>
        <textarea rows={2} value={alt} placeholder={t("image.altHint")} onChange={(e) => saveAlt(e.target.value)} />
      </Field>
      {meta && <p className="hint">{meta.w} × {meta.h} · WebP · {Math.round(meta.bytes / 1024)} KB</p>}
      <Row><Btn icon="image" label={t("image.replace")} onClick={onReplace} /></Row>
      <Slider label={t("prop.corners")} value={s.radius || 0} min={0} max={Math.round(Math.min(b.w, b.h) / 2)} onChange={(v) => set({ radius: v })} />
      <Slider label={t("image.border")} value={s.borderWidth || 0} min={0} max={30} onChange={(v) => set({ borderWidth: v })} />
      {(s.borderWidth || 0) > 0 && <Swatches label={t("image.borderColor")} value={s.borderColor} onChange={(c) => c && set({ borderColor: c })} />}
      <h4>{t("image.crop")}</h4>
      <div className="crop-grid">
        <Slider label={t("crop.left")} value={Math.round(crop.l * 100)} min={0} max={45} unit="%" onChange={(v) => setCrop("l", v)} />
        <Slider label={t("crop.right")} value={Math.round(crop.r * 100)} min={0} max={45} unit="%" onChange={(v) => setCrop("r", v)} />
        <Slider label={t("crop.top")} value={Math.round(crop.t * 100)} min={0} max={45} unit="%" onChange={(v) => setCrop("t", v)} />
        <Slider label={t("crop.bottom")} value={Math.round(crop.b * 100)} min={0} max={45} unit="%" onChange={(v) => setCrop("b", v)} />
      </div>
    </>
  );
}

function AudioControls({ b, store }: { b: Block; store: BookStore }) {
  const t = useT();
  const meta = cachedAssetMeta(b.contentJson.assetId || "");
  const [dur, setDur] = useState(meta?.durationMs || 0);
  useEffect(() => { if (b.contentJson.assetId) getAsset(b.contentJson.assetId).then((a) => a && setDur(a.durationMs)); }, [b.contentJson.assetId]);
  const trim = b.contentJson.trim || { start: 0, end: dur };
  const sec = (ms: number) => Math.round(ms / 100) / 10;
  const setTrim = (k: "start" | "end", v: number) => store.setBlocks([b.id], (x) => {
    const cur = x.contentJson.trim || { start: 0, end: dur };
    const next = { ...cur, [k]: v * 1000 };
    if (next.end - next.start < 300) return {};
    return { contentJson: { ...x.contentJson, trim: next } };
  }, `trim:${b.id}`);
  return (
    <>
      <p className="hint">{t("audio.tapToPlay")}</p>
      {dur > 0 && (
        <>
          <h4>{t("audio.trim")}</h4>
          <Slider label={t("audio.start")} value={sec(trim.start)} min={0} max={sec(dur)} step={0.1} unit=" s" onChange={(v) => setTrim("start", v)} />
          <Slider label={t("audio.end")} value={sec(trim.end || dur)} min={0} max={sec(dur)} step={0.1} unit=" s" onChange={(v) => setTrim("end", v)} />
        </>
      )}
      <Field label={t("prop.color")}><Swatches label={t("prop.color")} value={b.styleJson.fill} onChange={(c) => c && store.setBlocks([b.id], (x) => ({ styleJson: { ...x.styleJson, fill: c } }))} /></Field>
    </>
  );
}

// ---- the page ----------------------------------------------------------------------------------
export function PageSheet({ store, page, onClose, onPickImage, onNarrate }: { store: BookStore; page: Page; onClose: () => void; onPickImage: () => void; onNarrate: () => void }) {
  const t = useT();
  const bg = page.background;
  const setBg = (b: Background, k = "bg") => store.setPage(page.id, () => ({ background: b }), `${k}:${page.id}`);
  const [confirm, setConfirm] = useState(false);
  const toComic = () => {
    store.update((d) => {
      const pages = d.pages.map((p) => (p.id === page.id ? { ...p, layout: "comic" as const, panelGrid: presetPanels("4"), gutter: 16, border: COMIC_BORDER } : p));
      return d.pages === pages ? d : { ...d, pages };
    });
  };
  const toFree = () => {
    store.update((d) => ({
      ...d, pages: d.pages.map((p) => (p.id === page.id ? { ...p, layout: "freeform" as const, panelGrid: null } : p)),
      blocks: d.blocks.map((b) => (b.pageId === page.id && b.panelId ? { ...b, panelId: null, clipped: false } : b)),
    }));
    setConfirm(false);
  };
  return (
    <Sheet title={page.index < 0 ? t("page.cover") : t("page.title", { n: page.index + 1 })} onClose={onClose}>
      <h4>{t("bg.title")}</h4>
      <Row wrap>
        <Btn label={t("bg.solid")} active={bg.type === "solid"} onClick={() => setBg({ type: "solid", color: bg.type === "pattern" ? bg.bg : "#fffaf0" })} />
        <Btn label={t("bg.gradient")} active={bg.type === "gradient"} onClick={() => setBg({ type: "gradient", from: "#a7f0ff", to: "#c8b6ff", angle: 160 })} />
        <Btn label={t("bg.pattern")} active={bg.type === "pattern"} onClick={() => setBg({ type: "pattern", pattern: "dots", color: "#ffc6dd", bg: "#fffaf0" })} />
        <Btn icon="image" label={t("bg.photo")} active={bg.type === "image"} onClick={onPickImage} />
      </Row>
      {bg.type === "solid" && <Swatches label={t("bg.color")} value={bg.color} colors={SOFT} onChange={(c) => c && setBg({ type: "solid", color: c })} />}
      {bg.type === "gradient" && (
        <>
          <Field label={t("bg.from")}><Swatches label={t("bg.from")} value={bg.from} colors={SOFT.concat(["#ff9ecb", "#a7f0ff", "#c8b6ff", "#ffde59"])} onChange={(c) => c && setBg({ ...bg, from: c })} /></Field>
          <Field label={t("bg.to")}><Swatches label={t("bg.to")} value={bg.to} colors={SOFT.concat(["#ff7a59", "#6c4cff", "#2d8cff", "#2ecc71"])} onChange={(c) => c && setBg({ ...bg, to: c })} /></Field>
          <Slider label={t("bg.angle")} value={bg.angle} min={0} max={360} unit="°" onChange={(v) => setBg({ ...bg, angle: v })} />
        </>
      )}
      {bg.type === "pattern" && (
        <>
          <Row wrap>
            {(["dots", "grid", "lines", "stripes", "checks"] as const).map((pt) => <Btn key={pt} small label={t(`pattern.${pt}`)} active={bg.pattern === pt} onClick={() => setBg({ ...bg, pattern: pt })} />)}
          </Row>
          <Field label={t("bg.patternColor")}><Swatches label={t("bg.patternColor")} value={bg.color} colors={["#ffc6dd", "#c9d8f0", "#b9f6ca", "#ffe08a", "#d7c6ff", "#1d1b2f"]} onChange={(c) => c && setBg({ ...bg, color: c })} /></Field>
          <Field label={t("bg.color")}><Swatches label={t("bg.color")} value={bg.bg} colors={SOFT} onChange={(c) => c && setBg({ ...bg, bg: c })} /></Field>
        </>
      )}
      {bg.type === "image" && (
        <Row><Btn label={bg.fit === "cover" ? t("bg.fitWhole") : t("bg.fill")} onClick={() => setBg({ ...bg, fit: bg.fit === "cover" ? "contain" : "cover" })} /></Row>
      )}

      <h4>{t("narration.title")}</h4>
      <Field label={t("narration.text")}>
        <textarea rows={3} value={page.narration || ""} placeholder={t("narration.hint")} onChange={(e) => store.setPage(page.id, () => ({ narration: e.target.value }), `narr:${page.id}`)} />
      </Field>
      <Row><Btn icon="speak" label={t("narration.listen")} tone="purple" onClick={onNarrate} /></Row>

      {page.index >= 0 && (
        <>
          <h4>{t("page.kind")}</h4>
          {page.layout === "comic"
            ? <Row><Btn icon="page" label={t("page.makeFree")} onClick={() => setConfirm(true)} /></Row>
            : <Row><Btn icon="grid" label={t("page.makeComic")} onClick={toComic} /></Row>}
          {confirm && (
            <div className="confirm">
              <p>{t("page.makeFreeWarn")}</p>
              <Row><Btn label={t("cancel")} onClick={() => setConfirm(false)} /><Btn label={t("page.makeFreeYes")} tone="red" onClick={toFree} /></Row>
            </div>
          )}
        </>
      )}
      {page.layout === "comic" && <ComicControls store={store} page={page} />}
    </Sheet>
  );
}

export function ComicControls({ store, page }: { store: BookStore; page: Page }) {
  const t = useT();
  const { w: W, h: H } = PAGE_SIZE[store.doc.book.aspect];
  const setPage = (patch: Partial<Page>, k: string) => store.update((d) => refreshClipping({ ...d, pages: d.pages.map((p) => (p.id === page.id ? { ...p, ...patch } : p)) }, page.id, W, H), `${k}:${page.id}`);
  const bd = page.border;
  return (
    <>
      <h4>{t("comic.layout")}</h4>
      <div className="grid-picker">
        {GRID_PRESETS.map((g) => (
          <button key={g} className="grid-opt" aria-label={t("comic.grid", { n: g })} onClick={() => setPage({ panelGrid: presetPanels(g as GridPreset) }, "grid")}>
            <GridIcon preset={g} />
          </button>
        ))}
      </div>
      <Slider label={t("comic.gutter")} value={page.gutter} min={0} max={40} onChange={(v) => setPage({ gutter: v }, "gutter")} />
      <h4>{t("comic.border")}</h4>
      <Row wrap>
        {(["none", "thin", "thick", "rough"] as const).map((st) => <Btn key={st} small label={t(`border.${st}`)} active={bd.style === st} onClick={() => setPage({ border: { ...bd, style: st } }, "border")} />)}
      </Row>
      {bd.style !== "none" && (
        <>
          <Swatches label={t("comic.borderColor")} value={bd.color} onChange={(c) => c && setPage({ border: { ...bd, color: c } }, "bcolor")} />
          {bd.style !== "rough" && <Slider label={t("prop.corners")} value={bd.radius} min={0} max={40} onChange={(v) => setPage({ border: { ...bd, radius: v } }, "bradius")} />}
        </>
      )}
    </>
  );
}

export function PanelSheet({ store, page, panelId, onClose }: { store: BookStore; page: Page; panelId: string; onClose: () => void }) {
  const t = useT();
  const [msg, setMsg] = useState("");
  const panels = page.panelGrid || [];
  const i = panels.findIndex((p) => p.id === panelId);
  if (i < 0) return null;
  const { w: W, h: H } = PAGE_SIZE[store.doc.book.aspect];
  const apply = (next: typeof panels) => store.update((d) => {
    const pages = d.pages.map((p) => (p.id === page.id ? { ...p, panelGrid: next } : p));
    const ids = new Set(d.blocks.filter((b) => b.pageId === page.id).map((b) => b.id));
    return refreshClipping({ ...d, pages, blocks: d.blocks.map((b) => (ids.has(b.id) && b.panelId && !next.some((n) => n.id === b.panelId) ? { ...b, panelId: null, clipped: false } : b)) }, page.id, W, H);
  });
  const swap = (j: number) => { const n = [...panels]; [n[i], n[j]] = [n[j], n[i]]; apply(n); };
  return (
    <Sheet title={t("panel.title", { n: i + 1 })} onClose={onClose}>
      <p className="hint">{t("panel.hint")}</p>
      <Row wrap>
        <Btn icon="splitH" label={t("panel.splitH")} onClick={() => apply(splitPanel(panels, panelId, "h"))} />
        <Btn icon="splitV" label={t("panel.splitV")} onClick={() => apply(splitPanel(panels, panelId, "v"))} />
      </Row>
      <Row wrap>
        <Btn icon="back" label={t("panel.earlier")} disabled={i === 0} onClick={() => swap(i - 1)} />
        <Btn icon="next" label={t("panel.later")} disabled={i === panels.length - 1} onClick={() => swap(i + 1)} />
        <Btn icon="trash" label={t("panel.delete")} tone="red" onClick={() => { const n = deletePanel(panels, panelId); if (n) { apply(n); onClose(); } else setMsg(t("panel.cantDelete")); }} />
      </Row>
      {msg && <p className="hint warn">{msg}</p>}
      <ComicControls store={store} page={page} />
    </Sheet>
  );
}

export function GridIcon({ preset }: { preset: string }) {
  const ps = presetPanels(preset as GridPreset);
  return (
    <svg viewBox="0 0 30 40" width="30" height="40" aria-hidden>
      {ps.map((p) => <rect key={p.id} x={1.5 + p.x * 27 + 1} y={1.5 + p.y * 37 + 1} width={p.w * 27 - 2} height={p.h * 37 - 2} rx="1.5" fill="currentColor" opacity=".85" />)}
    </svg>
  );
}

// ---- pen / shapes pickers -------------------------------------------------------------------------
export function PenSheet({ tool, setTool, color, setColor, size, setSize, onClose }: { tool: string; setTool: (t: "pen" | "eraser") => void; color: string; setColor: (c: string) => void; size: number; setSize: (n: number) => void; onClose: () => void }) {
  const t = useT();
  return (
    <Sheet title={t("tool.draw")} onClose={onClose}>
      <Row>
        <Btn icon="pen" label={t("pen.pen")} active={tool === "pen"} onClick={() => setTool("pen")} />
        <Btn icon="eraser" label={t("pen.eraser")} active={tool === "eraser"} onClick={() => setTool("eraser")} />
      </Row>
      <Swatches label={t("prop.color")} value={color} onChange={(c) => c && setColor(c)} />
      <Slider label={t("pen.size")} value={size} min={2} max={60} onChange={setSize} />
      <p className="hint">{t("pen.hint")}</p>
    </Sheet>
  );
}

// the slim drawing bar: one row in place of the page strip, so the page keeps its room for drawing
const PEN_SIZES = [4, 10, 24];
export function PenBar({ tool, setTool, color, setColor, size, setSize }: { tool: string; setTool: (t: "pen" | "eraser") => void; color: string; setColor: (c: string) => void; size: number; setSize: (n: number) => void }) {
  const t = useT();
  return (
    <div className="pen-bar" role="toolbar" aria-label={t("tool.draw")}>
      <button className={`pen-tool ${tool === "eraser" ? "on" : ""}`} aria-pressed={tool === "eraser"} aria-label={t("pen.eraser")} title={t("pen.eraser")} onClick={() => setTool(tool === "eraser" ? "pen" : "eraser")}><Icon name="eraser" size={24} /></button>
      {/* one button for thickness: each tap goes small → medium → big */}
      <button className="pen-size" aria-label={`${t("pen.size")} ${size}`} title={t("pen.size")} onClick={() => { setSize(PEN_SIZES[(PEN_SIZES.indexOf(size) + 1) % PEN_SIZES.length]); setTool("pen"); }}>
        <i style={{ width: 6 + size * 0.9, height: 6 + size * 0.9, background: color }} />
      </button>
      <span className="pen-sep" />
      <div className="pen-colors">
        <Swatches label={t("prop.color")} value={color} onChange={(c) => { if (c) { setColor(c); setTool("pen"); } }} />
      </div>
    </div>
  );
}

export const SHAPES: ShapeKind[] = ["speech", "thought", "starburst", "rect", "ellipse", "arrow", "line"];
export function ShapeSheet({ onPick, onClose }: { onPick: (k: ShapeKind) => void; onClose: () => void }) {
  const t = useT();
  return (
    <Sheet title={t("tool.shapes")} onClose={onClose}>
      <div className="shape-picker">
        {SHAPES.map((k) => (
          <button key={k} className="shape-opt" onClick={() => onPick(k)}>
            <ShapeIcon kind={k} />
            <span>{t(`block.shape.${k}`)}</span>
          </button>
        ))}
      </div>
    </Sheet>
  );
}

function ShapeIcon({ kind }: { kind: ShapeKind }) {
  return (
    <svg viewBox="-4 -4 72 60" width="64" height="52" aria-hidden>
      <path d={shapePath(kind, 64, kind === "line" || kind === "arrow" ? 52 : 46, { tail: { x: 0.25, y: 1.12 } }, 3, 8)} fill={kind === "line" || kind === "arrow" ? "none" : kind === "starburst" ? "#ffd400" : "#fff"} stroke="currentColor" strokeWidth="3" strokeLinejoin="round" strokeLinecap="round" />
    </svg>
  );
}
