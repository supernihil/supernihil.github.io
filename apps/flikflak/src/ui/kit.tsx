import { createPortal } from "react-dom";
// Small building blocks. Buttons never wrap (an icon and one line), nothing floats over other controls.
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Icon } from "./Icon";
import { useT } from "../i18n";

export function Btn({ icon, label, onClick, tone, active, disabled, small, big, iconOnly, type = "button", className = "", title }: {
  icon?: string; label: string; onClick?: () => void; tone?: "primary" | "danger" | "ghost" | "accent"; active?: boolean; disabled?: boolean; small?: boolean; big?: boolean; iconOnly?: boolean; type?: "button" | "submit"; className?: string; title?: string;
}) {
  return (
    <button type={type} className={`btn ${tone ? `tone-${tone}` : ""} ${active ? "on" : ""} ${small ? "small" : ""} ${big ? "big" : ""} ${iconOnly ? "icon-only" : ""} ${className}`}
      onClick={onClick} disabled={disabled} aria-pressed={active === undefined ? undefined : active} aria-label={iconOnly ? label : undefined} title={title || (iconOnly ? label : undefined)}>
      {icon && <Icon name={icon} />}
      {!iconOnly && <span>{label}</span>}
    </button>
  );
}

export function Modal({ title, children, onClose, actions }: { title: string; children: ReactNode; onClose?: () => void; actions?: ReactNode }) {
  const t = useT();
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const prev = document.activeElement as HTMLElement | null;
    ref.current?.querySelector<HTMLElement>("input:not([type=range]), textarea, select, button:not(.x)")?.focus();
    const key = (e: KeyboardEvent) => { if (e.key === "Escape" && onClose) { e.stopPropagation(); onClose(); } };
    addEventListener("keydown", key, true);
    return () => { removeEventListener("keydown", key, true); prev?.focus?.({ preventScroll: true }); };
  }, []);
  // straight into <body>: no page layout (like the home page's column) may size or clip the backdrop
  return createPortal(
    <div className="scrim" onPointerDown={(e) => { if (e.target === e.currentTarget && onClose) onClose(); }}>
      <div className="modal" role="dialog" aria-modal="true" aria-label={title} ref={ref}>
        <header>
          <h2>{title}</h2>
          {onClose && <button className="x btn icon-only tone-ghost" onClick={onClose} aria-label={t("close")}><Icon name="close" /></button>}
        </header>
        <div className="modal-body">{children}</div>
        {actions && <footer>{actions}</footer>}
      </div>
    </div>,
    document.body,
  );
}

export function Slider({ label, value, min, max, step = 1, onChange, format }: { label: string; value: number; min: number; max: number; step?: number; onChange: (v: number) => void; format?: (v: number) => string }) {
  return (
    <label className="slider">
      <span className="slider-label"><span>{label}</span><b>{format ? format(value) : Math.round(value * 100) / 100}</b></span>
      <input type="range" min={min} max={max} step={step} value={value} onChange={(e) => onChange(+e.target.value)} />
    </label>
  );
}

export function Toggle({ label, value, onChange, icon }: { label: string; value: boolean; onChange: (v: boolean) => void; icon?: string }) {
  return (
    <button type="button" role="switch" aria-checked={value} className={`toggle ${value ? "on" : ""}`} onClick={() => onChange(!value)}>
      {icon && <Icon name={icon} />}
      <span className="toggle-label">{label}</span>
      <i className="knob" aria-hidden />
    </button>
  );
}

/** a row of choices, one selected */
export function Seg<T extends string | number>({ label, value, options, onChange }: { label: string; value: T; options: { value: T; label: string; icon?: string }[]; onChange: (v: T) => void }) {
  return (
    <div className="seg" role="radiogroup" aria-label={label}>
      {options.map((o) => (
        <button key={String(o.value)} type="button" role="radio" aria-checked={o.value === value} className={o.value === value ? "on" : ""} onClick={() => onChange(o.value)}>
          {o.icon && <Icon name={o.icon} size={20} />}<span>{o.label}</span>
        </button>
      ))}
    </div>
  );
}

export function Stepper({ label, value, min, max, onChange, format }: { label: string; value: number; min: number; max: number; onChange: (v: number) => void; format?: (v: number) => string }) {
  const t = useT();
  return (
    <div className="stepper" role="group" aria-label={label}>
      <span className="stepper-label">{label}</span>
      <button type="button" className="btn icon-only small" disabled={value <= min} onClick={() => onChange(value - 1)} aria-label={t("less")}><Icon name="minus" /></button>
      <output aria-live="polite">{format ? format(value) : value}</output>
      <button type="button" className="btn icon-only small" disabled={value >= max} onClick={() => onChange(value + 1)} aria-label={t("more")}><Icon name="plus" /></button>
    </div>
  );
}

export const SWATCHES = ["#1d1b2f", "#ffffff", "#ff3d2e", "#ff8a00", "#ffd400", "#2ecc71", "#00b3a6", "#2d8cff", "#6c4cff", "#ff5fa2", "#8b5a2b", "#9aa0a6"];

export function Swatches({ value, onChange, colors = SWATCHES, label, none }: { value?: string | null; onChange: (c: string | null) => void; colors?: string[]; label: string; none?: boolean }) {
  const t = useT();
  return (
    <div className="swatches" role="radiogroup" aria-label={label}>
      {none && <button type="button" className={`sw none ${!value ? "on" : ""}`} role="radio" aria-checked={!value} aria-label={t("color.none")} onClick={() => onChange(null)} />}
      {colors.map((c) => (
        <button type="button" key={c} className={`sw ${value?.toLowerCase() === c ? "on" : ""}`} style={{ background: c }} role="radio" aria-checked={value?.toLowerCase() === c} aria-label={c} onClick={() => onChange(c)} />
      ))}
      <label className="sw custom" aria-label={t("color.custom")}>
        <input type="color" value={value && /^#[0-9a-f]{6}$/i.test(value) ? value : "#000000"} onChange={(e) => onChange(e.target.value)} />
      </label>
    </div>
  );
}

/** a titled group inside a settings drawer */
export function Group({ title, children }: { title?: string; children: ReactNode }) {
  return <section className="group">{title && <h3>{title}</h3>}<div className="group-body">{children}</div></section>;
}

let toastSet: ((s: string | null) => void) | null = null;
let toastTimer: any = 0;
export function toast(s: string, ms = 2600) { toastSet?.(s); clearTimeout(toastTimer); toastTimer = setTimeout(() => toastSet?.(null), ms); }
export function ToastHost() {
  const [s, set] = useState<string | null>(null);
  useEffect(() => { toastSet = set; return () => { toastSet = null; }; }, []);
  return <div className={`toast ${s ? "show" : ""}`} role="status" aria-live="polite">{s}</div>;
}

export function Progress({ value, label }: { value: number; label: string }) {
  return <div className="progress" role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(value * 100)}><i style={{ width: `${Math.max(0, Math.min(1, value)) * 100}%` }} /></div>;
}

/**
 * A row that scrolls sideways when it does not fit. The edge where there is more to see fades out, so a
 * cut-off button reads as "scroll for more", never as something hidden under the next control.
 */
export function ScrollRow({ children, className = "", ...rest }: { children: ReactNode; className?: string; role?: string; "aria-label"?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const update = () => {
      el.toggleAttribute("data-more-l", el.scrollLeft > 2);
      el.toggleAttribute("data-more-r", el.scrollLeft + el.clientWidth < el.scrollWidth - 2);
    };
    update();
    el.addEventListener("scroll", update, { passive: true });
    const ro = new ResizeObserver(update);
    ro.observe(el);
    for (const c of Array.from(el.children)) ro.observe(c);
    const mo = new MutationObserver(update);
    mo.observe(el, { childList: true });
    return () => { el.removeEventListener("scroll", update); ro.disconnect(); mo.disconnect(); };
  }, []);
  return <div ref={ref} className={`bar-row scroll ${className}`} {...rest}>{children}</div>;
}
