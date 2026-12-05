// Draws a page in the DOM at its logical size (page units); the parent scales it with CSS.
import { memo, useEffect, useState, type CSSProperties } from "react";
import { assetGeneration, assetUrl, onAssetsReleased } from "../assets";
import { panelRect } from "../comic";
import { cssFont, FONTS, LINE_HEIGHT, TEXT_PAD } from "../fonts";
import { dashArray, strokeLine, strokePath } from "../pen";
import type { Stroke } from "../types";
import { isOpenShape, roughRect, shapePath, textBox } from "../shapes";
import type { Background, Block, Page } from "../types";

export function useAssetUrl(id?: string | null) {
  const [, force] = useState(0);
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => { const off = onAssetsReleased(() => { setUrl(null); force((n) => n + 1); }); return () => { off(); }; }, []);
  const gen = assetGeneration();
  useEffect(() => {
    let live = true;
    if (!id) { setUrl(null); return; }
    assetUrl(id).then((u) => live && setUrl(u));
    return () => { live = false; };
  }, [id, gen]);
  return url;
}

export function backgroundStyle(bg: Background, url: string | null): CSSProperties {
  switch (bg.type) {
    case "solid": return { background: bg.color };
    case "gradient": return { background: `linear-gradient(${bg.angle}deg, ${bg.from}, ${bg.to})` };
    case "image": return { background: `#fff ${url ? `url("${url}")` : ""} center / ${bg.fit} no-repeat` };
    case "pattern": {
      const c = bg.color, s = 32;
      const img = {
        dots: `radial-gradient(circle at ${s / 2}px ${s / 2}px, ${c} 3px, transparent 3.5px)`,
        grid: `linear-gradient(${c} 1.5px, transparent 1.5px), linear-gradient(90deg, ${c} 1.5px, transparent 1.5px)`,
        lines: `linear-gradient(transparent ${s - 1.5}px, ${c} ${s - 1.5}px)`,
        stripes: `repeating-linear-gradient(45deg, ${c} 0 ${s * 0.35}px, transparent ${s * 0.35}px ${s * 0.7}px)`,
        checks: `conic-gradient(${c} 25%, transparent 0 50%, ${c} 0 75%, transparent 0)`,
      }[bg.pattern];
      return { backgroundColor: bg.bg, backgroundImage: img, backgroundSize: bg.pattern === "stripes" ? undefined : bg.pattern === "checks" ? `${s * 2}px ${s * 2}px` : `${s}px ${s}px` };
    }
  }
}

function textCss(s: Block["styleJson"]): CSSProperties {
  return {
    font: cssFont(s), lineHeight: LINE_HEIGHT, color: s.color, textAlign: s.align,
    padding: TEXT_PAD, whiteSpace: "pre-wrap", overflowWrap: "anywhere",
    WebkitTextStroke: s.outline ? `${Math.max(2, (s.size || 36) / 9)}px ${s.outline}` : undefined,
    paintOrder: "stroke fill",
  };
}

// Where the finger or mouse was when typing started, so the caret can go exactly there.
let caretTarget: { x: number; y: number } | null = null;
export function setCaretTarget(pt: { x: number; y: number } | null) { caretTarget = pt; }

function placeCaret(el: HTMLElement) {
  const sel = getSelection();
  if (!sel) return;
  let range: Range | null = null;
  const pt = caretTarget;
  caretTarget = null;
  if (pt) {
    const doc = document as Document & { caretPositionFromPoint?: (x: number, y: number) => { offsetNode: Node; offset: number } | null; caretRangeFromPoint?: (x: number, y: number) => Range | null };
    if (doc.caretPositionFromPoint) {
      const cp = doc.caretPositionFromPoint(pt.x, pt.y);
      if (cp && el.contains(cp.offsetNode)) { range = document.createRange(); range.setStart(cp.offsetNode, cp.offset); }
    } else if (doc.caretRangeFromPoint) {
      const r = doc.caretRangeFromPoint(pt.x, pt.y);
      if (r && el.contains(r.startContainer)) range = r;
    }
  }
  if (range) range.collapse(true);
  else { range = document.createRange(); range.selectNodeContents(el); range.collapse(false); }   // no point, or tapped beside the words: the end
  sel.removeAllRanges();
  sel.addRange(range);
}

export function TextContent({ block, editing, onInput, box, vcenter }: { block: Block; editing?: boolean; onInput?: (t: string) => void; box?: { x: number; y: number; w: number; h: number }; vcenter?: boolean }) {
  const s = block.styleJson, text = block.contentJson.text || "";
  const style: CSSProperties = { ...textCss(s), position: "absolute", left: box?.x ?? 0, top: box?.y ?? 0, width: box?.w ?? "100%", height: box?.h ?? "100%", display: "flex", flexDirection: "column", justifyContent: vcenter ? "center" : "flex-start" };
  const mark = (t: string) => (s.highlight ? <span style={{ background: s.highlight, boxDecorationBreak: "clone", WebkitBoxDecorationBreak: "clone", padding: "0 3px" }}>{t}</span> : t);
  if (editing) {
    return (
      <div style={style}>
        {/* own key: never reuse the static text's DOM node, or its leftover state would wipe the words */}
        <div key="edit" className="text-edit" contentEditable="plaintext-only" suppressContentEditableWarning spellCheck
          ref={(el) => { if (el && el.dataset.init !== "1") { el.dataset.init = "1"; el.textContent = text; el.focus({ preventScroll: true }); placeCaret(el); } }}
          onInput={(e) => onInput?.((e.target as HTMLElement).innerText.replace(/\n$/, ""))}
          onPointerDown={(e) => e.stopPropagation()} />
      </div>
    );
  }
  return <div style={style}><div key="static">{mark(text)}</div></div>;
}

function ImageContent({ block }: { block: Block }) {
  const url = useAssetUrl(block.contentJson.assetId);
  const s = block.styleJson, cr = block.contentJson.crop || { l: 0, t: 0, r: 0, b: 0 };
  const vw = 1 - cr.l - cr.r, vh = 1 - cr.t - cr.b;
  return (
    <div style={{ position: "absolute", inset: 0, borderRadius: s.radius || 0, overflow: "hidden", boxShadow: s.borderWidth ? `inset 0 0 0 ${s.borderWidth}px ${s.borderColor || "#000"}` : undefined, background: url ? undefined : "repeating-linear-gradient(45deg,#eee 0 12px,#f7f7f7 12px 24px)" }}>
      {url && (
        <div style={{ position: "absolute", inset: 0, overflow: "hidden" }}>
          <img src={url} alt="" draggable={false} style={{ position: "absolute", left: `${(-cr.l / vw) * 100}%`, top: `${(-cr.t / vh) * 100}%`, width: `${100 / vw}%`, height: `${100 / vh}%`, objectFit: "cover", pointerEvents: "none" }} />
        </div>
      )}
      {s.borderWidth ? <div style={{ position: "absolute", inset: 0, borderRadius: s.radius || 0, boxShadow: `inset 0 0 0 ${s.borderWidth}px ${s.borderColor || "#000"}`, pointerEvents: "none" }} /> : null}
    </div>
  );
}

export function AudioContent({ block, playable }: { block: Block; playable?: boolean }) {
  const url = useAssetUrl(playable ? block.contentJson.assetId : null);
  const [playing, setPlaying] = useState(false);
  const [el, setEl] = useState<HTMLAudioElement | null>(null);
  const trim = block.contentJson.trim;
  const toggle = (e: React.PointerEvent) => {
    if (!playable || !el) return;
    e.stopPropagation();
    if (playing) { el.pause(); return; }
    el.currentTime = (trim?.start || 0) / 1000;
    el.play().catch(() => {});
  };
  return (
    <div className={`audio-badge ${playing ? "playing" : ""}`} style={{ background: block.styleJson.fill || "#6c4cff" }} onPointerDown={toggle}>
      <svg viewBox="0 0 24 24" width="55%" height="55%" fill="none" stroke="#fff" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
        {playing ? <path d="M8 7h3v10H8zM13 7h3v10h-3z" /> : <path d="M5 9h4l5-4v14l-5-4H5zM17 9a4 4 0 010 6" />}
      </svg>
      {url && <audio ref={setEl} src={url} preload="auto" onPlay={() => setPlaying(true)} onPause={() => setPlaying(false)} onEnded={() => setPlaying(false)}
        onTimeUpdate={(e) => { if (trim?.end && e.currentTarget.currentTime * 1000 >= trim.end) e.currentTarget.pause(); }} />}
    </div>
  );
}

export const BlockBody = memo(function BlockBody({ block, editing, onText, playable }: { block: Block; editing?: boolean; onText?: (t: string) => void; playable?: boolean }) {
  const s = block.styleJson, c = block.contentJson;
  switch (block.type) {
    case "text": return <TextContent block={block} editing={editing} onInput={onText} />;
    case "shape": {
      const sw = s.strokeWidth ?? 4;
      const kind = c.shape || "rect";
      return (
        <>
          <svg width={block.w} height={block.h} style={{ position: "absolute", inset: 0, overflow: "visible" }}>
            <path d={shapePath(kind, block.w, block.h, c, sw, s.radius ?? 14)} fill={isOpenShape(kind) ? "none" : s.fill || "none"} stroke={s.stroke || "none"} strokeWidth={sw} strokeLinejoin="round" strokeLinecap="round" />
          </svg>
          {(c.text || editing) && !isOpenShape(kind) && <TextContent block={block} editing={editing} onInput={onText} box={textBox(kind, block.w, block.h)} vcenter />}
        </>
      );
    }
    case "image": return <ImageContent block={block} />;
    case "pen": return (
      <svg width={block.w} height={block.h} style={{ position: "absolute", inset: 0, overflow: "visible" }}>
        {(c.strokes || []).map((st, i) => <StrokeSvg key={i} s={st} />)}
      </svg>
    );
    case "audio": return <AudioContent block={block} playable={playable} />;
  }
});

export function blockStyle(b: Block): CSSProperties {
  return {
    position: "absolute", left: b.x, top: b.y, width: b.w, height: b.h,
    transform: b.rotation ? `rotate(${b.rotation}deg)` : undefined, zIndex: b.z,
    opacity: b.styleJson.opacity ?? 1,
  };
}

export function PanelFrame({ page, W, H, children, highlight, selected }: { page: Page; W: number; H: number; children?: (panelId: string) => React.ReactNode; highlight?: string | null; selected?: string | null }) {
  const bd = page.border;
  const width = bd.style === "thick" ? 6 : bd.style === "rough" ? 3.5 : 2.5;
  return (
    <>
      {(page.panelGrid || []).map((p) => {
        const r = panelRect(p, W, H, page.gutter);
        const radius = bd.style === "rough" ? 0 : bd.radius;
        return (
          <div key={p.id} className={`panel ${highlight === p.id ? "drop" : ""} ${selected === p.id ? "sel" : ""}`} data-panel={p.id}
            style={{ position: "absolute", left: r.x, top: r.y, width: r.w, height: r.h, borderRadius: radius, overflow: "hidden", background: "#fff" }}>
            <div style={{ position: "absolute", left: -r.x, top: -r.y, width: W, height: H }}>{children?.(p.id)}</div>
          </div>
        );
      })}
      {bd.style !== "none" && (
        <svg width={W} height={H} style={{ position: "absolute", inset: 0, pointerEvents: "none", zIndex: 0 }}>
          {(page.panelGrid || []).map((p) => {
            const r = panelRect(p, W, H, page.gutter);
            return bd.style === "rough"
              ? <path key={p.id} d={roughRect(r.x, r.y, r.w, r.h, p.id)} fill="none" stroke={bd.color} strokeWidth={width} strokeLinejoin="round" />
              : <rect key={p.id} x={r.x} y={r.y} width={r.w} height={r.h} rx={bd.radius} fill="none" stroke={bd.color} strokeWidth={width} />;
          })}
        </svg>
      )}
    </>
  );
}

// Read-only page (thumbnails, shelf covers, reader)
export function StaticPage({ page, blocks, W, H, playable, onLink }: { page: Page; blocks: Block[]; W: number; H: number; playable?: boolean; onLink?: (url: string) => void }) {
  const bgUrl = useAssetUrl(page.background.type === "image" ? page.background.assetId : null);
  const sorted = [...blocks].sort((a, b) => a.z - b.z);
  const panelIds = new Set((page.layout === "comic" ? page.panelGrid || [] : []).map((p) => p.id));
  const draw = (b: Block) => (
    <div key={b.id} style={blockStyle(b)} onClick={b.styleJson.link && onLink ? (e) => { e.stopPropagation(); onLink(b.styleJson.link!); } : undefined}
      className={b.styleJson.link && onLink ? "has-link" : undefined}>
      <BlockBody block={b} playable={playable} />
    </div>
  );
  return (
    <div className="page-surface" style={{ width: W, height: H, ...backgroundStyle(page.background, bgUrl) }}>
      {page.layout === "comic" && <PanelFrame page={page} W={W} H={H}>{(pid) => sorted.filter((b) => b.panelId === pid).map(draw)}</PanelFrame>}
      {sorted.filter((b) => !b.panelId || !panelIds.has(b.panelId)).map(draw)}
    </div>
  );
}

export const fontLabel = (k: keyof typeof FONTS) => FONTS[k].label;

export function StrokeSvg({ s }: { s: Stroke }) {
  return s.dashed
    ? <path d={strokeLine(s)} fill="none" stroke={s.color} strokeWidth={s.size} strokeDasharray={dashArray(s)} strokeLinecap="round" strokeLinejoin="round" />
    : <path d={strokePath(s)} fill={s.color} />;
}
