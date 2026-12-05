import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useT } from "./i18n";
import { pageText, speak, speechSupported, stopSpeaking } from "./narration";
import { StaticPage } from "./editor/PageView";
import type { BookDoc } from "./types";
import { PAGE_SIZE } from "./types";
import { Btn } from "./ui/kit";
import { reducedMotion } from "./util";

export function Reader({ doc, startPage, onClose }: { doc: BookDoc; startPage?: string; onClose: () => void }) {
  const t = useT();
  const pages = useMemo(() => [...doc.pages].sort((a, b) => a.index - b.index), [doc.pages]);
  const [i, setI] = useState(Math.max(0, pages.findIndex((p) => p.id === startPage)));
  const [dir, setDir] = useState<"next" | "prev" | null>(null);
  const [speaking, setSpeaking] = useState(false);
  const [link, setLink] = useState<string | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(1);
  const { w: W, h: H } = PAGE_SIZE[doc.book.aspect];
  const swipe = useRef<{ x: number; y: number } | null>(null);
  const voice = (() => { try { return localStorage.getItem("chapbook.voice"); } catch { return null; } })();

  useLayoutEffect(() => {
    const ro = new ResizeObserver(() => { const r = box.current!.getBoundingClientRect(); setScale(Math.min((r.width - 16) / W, (r.height - 16) / H)); });
    ro.observe(box.current!);
    return () => ro.disconnect();
  }, [W, H]);
  useEffect(() => () => stopSpeaking(), []);
  useEffect(() => { stopSpeaking(); setSpeaking(false); }, [i]);

  const go = (d: number) => {
    const n = i + d;
    if (n < 0 || n >= pages.length) return;
    setDir(reducedMotion() ? null : d > 0 ? "next" : "prev");
    setI(n);
  };
  useEffect(() => {
    const key = (e: KeyboardEvent) => { if (e.key === "ArrowRight" || e.key === " ") go(1); if (e.key === "ArrowLeft") go(-1); if (e.key === "Escape") onClose(); };
    addEventListener("keydown", key);
    return () => removeEventListener("keydown", key);
  });
  const page = pages[i];
  const text = pageText(page, doc.blocks);

  return (
    <div className="reader" role="dialog" aria-label={doc.book.title}>
      <header className="topbar">
        <Btn icon="back" label={t("reader.back")} onClick={onClose} tone="ghost" />
        <h2 className="reader-title">{doc.book.title}</h2>
        <div className="spacer" />
        {speechSupported() && (
          speaking
            ? <Btn icon="stop" label={t("audio.stop")} tone="red" onClick={() => { stopSpeaking(); setSpeaking(false); }} />
            : <Btn icon="speak" label={t("narration.readAloud")} tone="purple" disabled={!text} onClick={() => { setSpeaking(true); speak(text, doc.book.language, voice, () => setSpeaking(false)); }} />
        )}
      </header>
      <div className="reader-stage" ref={box}
        onPointerDown={(e) => { swipe.current = { x: e.clientX, y: e.clientY }; }}
        onPointerUp={(e) => {
          const s = swipe.current; swipe.current = null;
          if (s && Math.abs(e.clientX - s.x) > 60 && Math.abs(e.clientX - s.x) > Math.abs(e.clientY - s.y)) go(e.clientX < s.x ? 1 : -1);
        }}>
        <div key={page.id} className={`reader-page ${dir ? `flip-${dir}` : ""}`} style={{ width: W * scale, height: H * scale }}>
          <div style={{ transform: `scale(${scale})`, transformOrigin: "0 0", width: W, height: H }}>
            <StaticPage page={page} blocks={doc.blocks.filter((b) => b.pageId === page.id)} W={W} H={H} playable onLink={setLink} />
          </div>
        </div>
      </div>
      <footer className="reader-nav">
        <Btn icon="back" label={t("reader.prev")} onClick={() => go(-1)} disabled={i === 0} />
        <span className="reader-count">{page.index < 0 ? t("page.cover") : t("reader.pageOf", { n: page.index + 1, m: pages.length - 1 })}</span>
        <Btn icon="next" label={t("reader.next")} onClick={() => go(1)} disabled={i === pages.length - 1} />
      </footer>
      {link && (
        <div className="scrim" onClick={() => setLink(null)}>
          <div className="modal" role="dialog" aria-label={t("link.title")} onClick={(e) => e.stopPropagation()}>
            <header><h2>{t("link.title")}</h2></header>
            <div className="modal-body"><p className="quote">{link}</p><p className="hint">{t("link.hint")}</p></div>
            <footer>
              <Btn label={t("cancel")} onClick={() => setLink(null)} />
              <Btn icon="link" label={t("link.open")} tone="blue" onClick={() => { if (/^https?:\/\//i.test(link)) window.open(link, "_blank", "noopener"); setLink(null); }} />
            </footer>
          </div>
        </div>
      )}
    </div>
  );
}
