// Making the finished film: video, GIF, pictures, a printable flipbook, or the whole project as a file.
import { useEffect, useState } from "react";
import { useT } from "../../i18n";
import { flush, useStore } from "../../state/store";
import { capabilities, cancelExport, checkpointOf, cleanExport, runExport, type ExportProgress, type Format } from "../../export/exporter";
import { exportProjectZip } from "../../export/project-file";
import { duration, anglesOf } from "../../model/resolve";
import { Btn, Seg, Progress, toast } from "../kit";
import { Icon } from "../Icon";
import { fmtBytes, fmtTime, shareOrDownload } from "../../lib/util";

const FORMATS: { id: Format; icon: string }[] = [
  { id: "mp4", icon: "video" },
  { id: "gif", icon: "image" },
  { id: "pdf", icon: "film" },
  { id: "png", icon: "folder" },
  { id: "webm", icon: "video" },
];

export function ExportPanel() {
  const t = useT();
  const p = useStore((s) => s.project)!;
  const [format, setFormat] = useState<Format>("mp4");
  const [height, setHeight] = useState(Math.min(1080, p.height));
  const [caps, setCaps] = useState<{ mp4: boolean; webm: boolean; hevc: boolean } | null>(null);
  const [hevc, setHevc] = useState(false);
  // "" the edited film; an angle id: that camera's pictures only
  const [view, setView] = useState("");
  const angles = anglesOf(p);
  const [prog, setProg] = useState<ExportProgress | null>(null);
  const [result, setResult] = useState<File | null>(null);
  const [resume, setResume] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [projBusy, setProjBusy] = useState(false);

  useEffect(() => { capabilities().then(setCaps); }, []);
  useEffect(() => {
    setResult(null);
    setResume(null);
    if (format === "mp4" || format === "webm") checkpointOf(p.id, format, height, view).then((c) => setResume(c && c.frame > 0 && c.frame < duration(p) ? c.frame : null)).catch(() => {});
  }, [format, height, view]);

  const ok = (f: Format) => (f === "mp4" ? caps?.mp4 : f === "webm" ? caps?.webm : true);
  const sizes = [1080, 720, 480].filter((h) => h <= Math.max(480, Math.min(p.width, p.height))); // by the short side

  async function go() {
    setBusy(true);
    setResult(null);
    await flush();
    try {
      const f = await runExport(useStore.getState().project!, format, height, setProg, hevc && format === "mp4", view);
      setResult(f);
      setResume(null);
      if (format === "mp4" || format === "webm") cleanExport(p.id, format, height, view).catch(() => {});
    } catch (e: any) {
      if (e?.name === "AbortError" || /cancel/.test(String(e?.message))) {
        toast(t("export.cancelled"));
        checkpointOf(p.id, format, height, view).then((c) => setResume(c?.frame || null)).catch(() => {});
      } else { console.error(e); toast(t("export.failed")); }
    } finally { setBusy(false); setProg(null); }
  }

  const stage = prog ? t("export.stage." + prog.stage) : "";
  return (
    <section className="export" aria-label={t("mode.export")}>
      {!p.frames.length && <p className="note">{t("export.empty")}</p>}
      <div className="formats" role="radiogroup" aria-label={t("export.format")}>
        {FORMATS.map((f) => (
          <button key={f.id} role="radio" aria-checked={format === f.id} className={`format ${format === f.id ? "on" : ""}`} disabled={busy || !ok(f.id)} onClick={() => setFormat(f.id)}>
            <Icon name={f.icon} size={28} />
            <b>{t("export.f." + f.id)}</b>
            <small>{ok(f.id) === false ? t("export.unsupported") : t("export.d." + f.id)}</small>
          </button>
        ))}
      </div>
      {angles.length > 1 && (
        <Seg label={t("export.which")} value={view} onChange={setView} options={[{ value: "", label: t("export.edited") }, ...angles.map((a, i) => ({ value: a.id, label: a.name || t("angles.name", { n: i + 1 }) }))]} />
      )}
      {format !== "gif" && format !== "pdf" && (
        <Seg label={t("export.size")} value={height} onChange={setHeight} options={sizes.map((h) => ({ value: h, label: `${h}p` }))} />
      )}
      {format === "mp4" && caps?.hevc && (
        <Seg label={t("export.codec")} value={hevc ? "h265" : "h264"} onChange={(v) => setHevc(v === "h265")} options={[{ value: "h264", label: "H.264" }, { value: "h265", label: "H.265" }]} />
      )}
      <div className="export-go">
        {!busy && <Btn icon="film" tone="primary" big label={resume ? t("export.resume", { n: resume }) : t("export.make")} disabled={!p.frames.length || !ok(format)} onClick={go} />}
        {!busy && resume !== null && <Btn icon="close" label={t("export.restart")} onClick={async () => { await cleanExport(p.id, format, height, view); setResume(null); }} />}
        {busy && <Btn icon="stop" label={t("export.cancel")} tone="danger" onClick={() => cancelExport(format, height, view)} />}
      </div>
      {prog && (
        <div className="export-progress" aria-live="polite">
          <Progress value={prog.total ? prog.done / prog.total : 0} label={stage} />
          <p className="note">{stage} {prog.total > 1 ? `${prog.done}/${prog.total}` : ""} {prog.eta > 0 ? `· ${t("export.left", { s: fmtTime(prog.eta) })}` : ""}</p>
        </div>
      )}
      {result && (
        <div className="export-result">
          {result.type.startsWith("video/") && <video src={URL.createObjectURL(result)} controls playsInline className="result-video" />}
          {result.type === "image/gif" && <img src={URL.createObjectURL(result)} alt={p.name} className="result-video" />}
          <p className="note">{result.name} · {fmtBytes(result.size)}</p>
          <Btn icon="share" tone="primary" label={t("export.share")} onClick={() => shareOrDownload(result)} />
        </div>
      )}
      <hr />
      <Btn icon="download" label={t("export.project")} disabled={projBusy} onClick={async () => { setProjBusy(true); await flush(); try { await exportProjectZip(p.id); } catch { toast(t("export.failed")); } finally { setProjBusy(false); } }} />
      <p className="note small">{t("export.projectHelp")}</p>
    </section>
  );
}
