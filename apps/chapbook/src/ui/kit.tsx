import { isKeyboardProxy } from "../util";
import { useEffect, useRef, type ReactNode } from "react";
import { Icon } from "./Icon";
import { useT } from "../i18n";

export function Btn({ icon, label, onClick, tone, active, disabled, small, iconOnly, type = "button", className = "" }: {
  icon?: string; label: string; onClick?: () => void; tone?: string; active?: boolean; disabled?: boolean; small?: boolean; iconOnly?: boolean; type?: "button" | "submit"; className?: string;
}) {
  return (
    <button type={type} className={`btn ${tone ? `tone-${tone}` : ""} ${active ? "on" : ""} ${small ? "small" : ""} ${iconOnly ? "icon-only" : ""} ${className}`}
      onClick={onClick} disabled={disabled} aria-pressed={active === undefined ? undefined : active} aria-label={iconOnly ? label : undefined} title={iconOnly ? label : undefined}>
      {icon && <Icon name={icon} />}
      {!iconOnly && <span>{label}</span>}
    </button>
  );
}

export function Modal({ title, children, onClose, wide, actions }: { title: string; children: ReactNode; onClose?: () => void; wide?: boolean; actions?: ReactNode }) {
  const t = useT();
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const prev = document.activeElement as HTMLElement | null;
    ref.current?.querySelector<HTMLElement>("input, textarea, select, button:not(.x)")?.focus();
    const key = (e: KeyboardEvent) => { if (e.key === "Escape" && onClose) onClose(); };
    addEventListener("keydown", key);
    return () => { removeEventListener("keydown", key); if (!isKeyboardProxy(prev)) prev?.focus?.(); };
  }, []);
  return (
    <div className="scrim" onPointerDown={(e) => { if (e.target === e.currentTarget && onClose) onClose(); }}>
      <div className={`modal ${wide ? "wide" : ""}`} role="dialog" aria-modal="true" aria-label={title} ref={ref}>
        <header>
          <h2>{title}</h2>
          {onClose && <button className="x btn icon-only" onClick={onClose} aria-label={t("close")}><Icon name="close" /></button>}
        </header>
        <div className="modal-body">{children}</div>
        {actions && <footer>{actions}</footer>}
      </div>
    </div>
  );
}

export function Sheet({ title, children, onClose }: { title: string; children: ReactNode; onClose: () => void }) {
  const t = useT();
  return (
    <section className="sheet" aria-label={title}>
      <header>
        <h3>{title}</h3>
        <button className="btn icon-only" onClick={onClose} aria-label={t("close")}><Icon name="close" /></button>
      </header>
      <div className="sheet-body">{children}</div>
    </section>
  );
}

export const SWATCHES = ["#1d1b2f", "#ffffff", "#ff3d2e", "#ff8a00", "#ffd400", "#2ecc71", "#00b3a6", "#2d8cff", "#6c4cff", "#ff5fa2", "#8b5a2b", "#9aa0a6"];
export const SOFT = ["#fffaf0", "#ffffff", "#ffe3e0", "#ffe9cc", "#fff6bf", "#dcf7e6", "#d4f4f1", "#dbeaff", "#e7e0ff", "#ffe0ef", "#efe2d3", "#1d1b2f"];

export function Swatches({ value, onChange, colors = SWATCHES, none, label }: { value?: string | null; onChange: (c: string | null) => void; colors?: string[]; none?: boolean; label: string }) {
  const t = useT();
  return (
    <div className="swatches" role="radiogroup" aria-label={label}>
      {none && <button className={`sw none ${!value ? "on" : ""}`} role="radio" aria-checked={!value} aria-label={t("color.none")} onClick={() => onChange(null)} />}
      {colors.map((c) => (
        <button key={c} className={`sw ${value?.toLowerCase() === c ? "on" : ""}`} style={{ background: c }} role="radio" aria-checked={value?.toLowerCase() === c} aria-label={c} onClick={() => onChange(c)} />
      ))}
      <label className="sw custom" aria-label={t("color.custom")}>
        <input type="color" value={value && /^#[0-9a-f]{6}$/i.test(value) ? value : "#000000"} onChange={(e) => onChange(e.target.value)} />
      </label>
    </div>
  );
}

export function Slider({ label, value, min, max, step = 1, onChange, unit = "" }: { label: string; value: number; min: number; max: number; step?: number; onChange: (v: number) => void; unit?: string }) {
  return (
    <label className="slider">
      <span>{label} <b>{Math.round(value * 100) / 100}{unit}</b></span>
      <input type="range" min={min} max={max} step={step} value={value} onChange={(e) => onChange(+e.target.value)} />
    </label>
  );
}

export function Row({ children, wrap }: { children: ReactNode; wrap?: boolean }) { return <div className={`row ${wrap ? "wrap" : ""}`}>{children}</div>; }
export function Field({ label, children }: { label: string; children: ReactNode }) { return <label className="field"><span>{label}</span>{children}</label>; }

export function Toast({ text }: { text: string | null }) {
  return <div className={`toast ${text ? "show" : ""}`} role="status" aria-live="polite">{text}</div>;
}
