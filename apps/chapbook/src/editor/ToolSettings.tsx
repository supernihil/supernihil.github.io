// The one place for tool settings, opened from the ••• button. It shows only what fits what you are doing:
// drawing → thickness, colour, dotted line; text → letters, size, colour; shapes → colour.
// Photos and sounds have no settings, so they get no ••• button at all.
import { FONTS } from "../fonts";
import { useT } from "../i18n";
import type { Block, FontKey } from "../types";
import { Icon } from "../ui/Icon";
import { SOFT, Slider, Swatches } from "../ui/kit";
import type { BookStore } from "./store";

export type PenTool = "pen" | "eraser";
const SIZES = [4, 10, 24];

/** what settings a selection has, or null when there are none */
export function settingsFor(blocks: Block[]): "text" | "bubble" | "shape" | "drawing" | null {
  if (blocks.length !== 1) return null;
  const b = blocks[0];
  if (b.styleJson.locked) return null;
  if (b.type === "text") return "text";
  if (b.type === "pen") return "drawing";
  if (b.type === "shape") return b.contentJson.shape === "speech" || b.contentJson.shape === "thought" ? "bubble" : "shape";
  return null;
}

function Row({ children, label }: { children: React.ReactNode; label: string }) {
  return <div className="ts-row" role="group" aria-label={label}>{children}</div>;
}

function LineControls({ size, setSize, color, setColor, dashed, setDashed }: { size: number; setSize: (n: number) => void; color: string; setColor: (c: string) => void; dashed: boolean; setDashed: (v: boolean) => void }) {
  const t = useT();
  return (
    <>
      <Row label={t("pen.size")}>
        {SIZES.map((n) => (
          <button key={n} className={`ts-btn ${size === n ? "on" : ""}`} aria-pressed={size === n} aria-label={`${t("pen.size")} ${n}`} onClick={() => setSize(n)}>
            <i className="ts-dot" style={{ width: 6 + n * 0.9, height: 6 + n * 0.9, background: color }} />
          </button>
        ))}
        <span className="ts-sep" />
        <button className={`ts-btn wide ${dashed ? "on" : ""}`} aria-pressed={dashed} onClick={() => setDashed(!dashed)}>
          <svg width="44" height="12" viewBox="0 0 44 12" aria-hidden><path d="M4 6H40" stroke={color} strokeWidth="5" strokeLinecap="round" strokeDasharray={dashed ? "3 8" : undefined} /></svg>
          <span>{t("pen.dashed")}</span>
        </button>
      </Row>
      <Row label={t("prop.color")}><Swatches label={t("prop.color")} value={color} onChange={(c) => c && setColor(c)} /></Row>
    </>
  );
}

/** settings for the drawing tool itself: they apply to the next lines drawn */
export function PenSettings({ tool, setTool, color, setColor, size, setSize, dashed, setDashed }: {
  tool: PenTool; setTool: (t: PenTool) => void; color: string; setColor: (c: string) => void; size: number; setSize: (n: number) => void; dashed: boolean; setDashed: (v: boolean) => void;
}) {
  const t = useT();
  const pen = (f: () => void) => () => { f(); setTool("pen"); };
  return (
    <div className="tool-settings" aria-label={t("settings")}>
      <LineControls size={size} setSize={(n) => pen(() => setSize(n))()} color={color} setColor={(c) => pen(() => setColor(c))()} dashed={dashed} setDashed={(v) => pen(() => setDashed(v))()} />
      <Row label={t("pen.eraser")}>
        <button className={`ts-btn wide ${tool === "eraser" ? "on" : ""}`} aria-pressed={tool === "eraser"} onClick={() => setTool(tool === "eraser" ? "pen" : "eraser")}>
          <Icon name="eraser" size={22} /><span>{t("pen.eraser")}</span>
        </button>
      </Row>
    </div>
  );
}

/** settings for the selected thing */
export function BlockSettings({ store, block }: { store: BookStore; block: Block }) {
  const t = useT();
  const kind = settingsFor([block]);
  const s = block.styleJson;
  const set = (patch: Partial<Block["styleJson"]>, key: string) => store.setBlocks([block.id], (x) => ({ styleJson: { ...x.styleJson, ...patch } }), `${key}:${block.id}`);
  if (kind === "drawing") {
    const st = block.contentJson.strokes || [];
    const first = st[0] || { color: "#1d1b2f", size: 10 };
    const setStrokes = (f: (x: (typeof st)[number]) => Partial<(typeof st)[number]>, key: string) =>
      store.setBlocks([block.id], (x) => ({ contentJson: { strokes: (x.contentJson.strokes || []).map((y) => ({ ...y, ...f(y) })) } }), `${key}:${block.id}`);
    return (
      <div className="tool-settings" aria-label={t("settings")}>
        <LineControls size={SIZES.reduce((a, n) => (Math.abs(n - first.size) < Math.abs(a - first.size) ? n : a), SIZES[0])} setSize={(n) => setStrokes(() => ({ size: n }), "pensize")}
          color={first.color} setColor={(c) => setStrokes(() => ({ color: c }), "pencolor")}
          dashed={!!first.dashed} setDashed={(v) => setStrokes(() => ({ dashed: v || undefined }), "pendash")} />
      </div>
    );
  }
  if (!kind) return null;
  const textRows = (
    <>
      <Row label={t("text.font")}>
        {(Object.keys(FONTS) as FontKey[]).map((k) => (
          <button key={k} className={`ts-btn font ${s.font === k ? "on" : ""}`} aria-pressed={s.font === k} style={{ fontFamily: FONTS[k].css }} onClick={() => set({ font: k }, "font")}>Aa</button>
        ))}
      </Row>
      <div className="ts-row slim"><Slider label={t("text.size")} value={s.size || 36} min={10} max={160} onChange={(v) => set({ size: v }, "size")} /></div>
      <Row label={t("text.color")}><Swatches label={t("text.color")} value={s.color} onChange={(c) => c && set({ color: c }, "color")} /></Row>
    </>
  );
  const fillRow = (
    <Row label={t("prop.fill")}>
      <Swatches label={t("prop.fill")} value={s.fill} none onChange={(c) => set({ fill: c || "transparent" }, "fill")} colors={["#ffffff", ...SOFT.slice(2, 11), "#ffd400", "#1d1b2f"]} />
    </Row>
  );
  return (
    <div className="tool-settings" aria-label={t("settings")}>
      {kind === "text" && textRows}
      {kind === "bubble" && <>{textRows}{fillRow}</>}
      {kind === "shape" && fillRow}
    </div>
  );
}
