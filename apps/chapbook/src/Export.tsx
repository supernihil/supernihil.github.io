import { useEffect, useRef, useState } from "react";
import { loadBook } from "./db";
import { canSaveInPlace, downloadChapbook, hasFileHandle, saveToFile } from "./fileio";
import { useT } from "./i18n";
import { memState } from "./memory";
import { estimatePdfBytes, exportPdf, PDF_LIMIT } from "./pdf";
import { Btn, Modal, Row } from "./ui/kit";
import { download, fmtBytes, isQuotaOrMemory } from "./util";

export function ExportModal({ bookId, onClose, toast, flush }: { bookId: string; onClose: () => void; toast: (s: string) => void; flush?: () => Promise<void> }) {
  const t = useT();
  const [handle, setHandle] = useState(false);
  const [est, setEst] = useState<{ normal: number; low: number } | null>(null);
  const [quality, setQuality] = useState<"normal" | "low">("normal");
  const [progress, setProgress] = useState<{ n: number; m: number } | null>(null);
  const [refused, setRefused] = useState(false);
  const abort = useRef<AbortController | null>(null);
  const inPlace = canSaveInPlace();

  useEffect(() => {
    hasFileHandle(bookId).then(setHandle);
    (async () => {
      await flush?.();
      const doc = await loadBook(bookId);
      if (!doc) return;
      const e = { normal: estimatePdfBytes(doc, "normal"), low: estimatePdfBytes(doc, "low") };
      setEst(e);
      if (e.normal > PDF_LIMIT) setQuality("low");
    })();
  }, [bookId]);

  const saveFile = async (pickNew = false) => {
    await flush?.();
    try {
      const r = await saveToFile(bookId, pickNew);
      if (r === "saved") { toast(t("export.savedInPlace")); setHandle(true); }
      if (r === "downloaded") toast(t("export.downloaded"));
    } catch { toast(t("export.failed")); }
  };

  const makePdf = async () => {
    if (memState() === "high") { setRefused(true); return; }
    await flush?.();
    const ac = new AbortController();
    abort.current = ac;
    const run = () => exportPdf(bookId, { quality }, (n, m) => setProgress({ n, m }), ac.signal);
    try {
      let out;
      try { out = await run(); }
      catch (e) { if (isQuotaOrMemory(e) && !ac.signal.aborted) { toast(t("memory.retry")); out = await run(); } else throw e; }
      download(out.blob, out.name);
      toast(t("pdf.done", { size: fmtBytes(out.blob.size) }));
    } catch (e) {
      if ((e as any)?.name !== "AbortError") toast(isQuotaOrMemory(e) ? t("memory.failed") : t("pdf.failed"));
    } finally { setProgress(null); abort.current = null; }
  };

  if (progress) {
    return (
      <Modal title={t("pdf.making")}>
        <p className="big-number">{t("pdf.progress", { n: progress.n, m: progress.m })}</p>
        <div className="progress"><i style={{ width: `${(progress.n / progress.m) * 100}%` }} /></div>
        <Row><Btn icon="close" label={t("cancel")} tone="red" onClick={() => abort.current?.abort()} /></Row>
      </Modal>
    );
  }

  return (
    <Modal title={t("export.title")} onClose={onClose} wide>
      <section className="export-block">
        <h4>📦 {t("export.fileTitle")}</h4>
        <p>{t("export.fileText")}</p>
        <Row wrap>
          {inPlace
            ? <>
                <Btn icon="save" label={handle ? t("export.saveAgain") : t("export.saveFile")} tone="blue" onClick={() => saveFile(false)} />
                {handle && <Btn icon="save" label={t("export.saveAs")} onClick={() => saveFile(true)} />}
              </>
            : <Btn icon="download" label={t("export.download")} tone="blue" onClick={() => downloadChapbook(bookId).then(() => toast(t("export.downloaded")))} />}
        </Row>
        {!inPlace && <p className="hint">{t("export.safariNote")}</p>}
      </section>
      <section className="export-block">
        <h4>🖨️ {t("pdf.title")}</h4>
        <p>{t("pdf.text")}</p>
        {est && <p className="hint">{t("pdf.estimate", { size: fmtBytes(quality === "low" ? est.low : est.normal) })}</p>}
        {est && est.normal > PDF_LIMIT && <p className="hint warn">{t("pdf.tooBig")}</p>}
        <Row wrap>
          <Btn small label={t("pdf.normal")} active={quality === "normal"} onClick={() => setQuality("normal")} />
          <Btn small label={t("pdf.low")} active={quality === "low"} onClick={() => setQuality("low")} />
        </Row>
        <Row><Btn icon="pdf" label={t("pdf.make")} tone="orange" onClick={makePdf} /></Row>
        {refused && <p className="hint warn">{t("memory.refusePdf")}</p>}
      </section>
    </Modal>
  );
}
