// App settings: language, look, storage, keyboard map.
import { useEffect, useState } from "react";
import { setLanguage, currentLanguage, useT } from "../i18n";
import { estimate, persist, persisted } from "../storage/storage";
import { listProjects, vacuum } from "../storage/projects";
import { Btn, Group, Modal, Seg, toast } from "./kit";
import { fmtBytes } from "../lib/util";

export function Keys() {
  const t = useT();
  const rows: [string, string][] = [
    ["Space", t("keys.shutter")], ["Space / K", t("keys.play")], ["← →", t("keys.step")], ["Home / End", t("keys.ends")],
    ["Delete", t("keys.delete")], ["Ctrl Z", t("keys.undo")], ["Ctrl Shift Z", t("keys.redo")], ["1 – 6", t("keys.modes")], ["?", t("keys.help")],
    ["Enter, PageDown", t("keys.remote")], ["MIDI", t("keys.midi")],
  ];
  return <table className="keys"><tbody>{rows.map(([k, v]) => <tr key={k}><th><kbd>{k}</kbd></th><td>{v}</td></tr>)}</tbody></table>;
}

export function Settings({ onClose }: { onClose: () => void }) {
  const t = useT();
  const [est, setEst] = useState({ usage: 0, quota: 0 });
  const [kept, setKept] = useState(false);
  const [busy, setBusy] = useState(false);
  const [theme, setTheme] = useState<string>(() => { try { return localStorage.getItem("stap.theme") || "auto"; } catch { return "auto"; } });
  const refresh = () => { estimate().then(setEst); persisted().then(setKept); };
  useEffect(refresh, []);
  return (
    <Modal title={t("settings")} onClose={onClose}>
      <div className="settings">
        <Group title={t("set.language")}>
          <Seg label={t("set.language")} value={currentLanguage()} onChange={setLanguage} options={[{ value: "da", label: "Dansk" }, { value: "en", label: "English" }]} />
        </Group>
        <Group title={t("set.theme")}>
          <Seg label={t("set.theme")} value={theme} onChange={(v) => {
            setTheme(v);
            try { v === "auto" ? localStorage.removeItem("stap.theme") : localStorage.setItem("stap.theme", v); } catch {}
            if (v === "auto") delete document.documentElement.dataset.theme; else document.documentElement.dataset.theme = v;
          }} options={[{ value: "auto", label: t("set.auto") }, { value: "light", label: t("set.light") }, { value: "dark", label: t("set.dark") }]} />
        </Group>
        <Group title={t("set.storage")}>
          <p className="note">{t("set.used", { used: fmtBytes(est.usage), free: fmtBytes(Math.max(0, est.quota - est.usage)) })}</p>
          <div className="meter wide" aria-hidden><i style={{ width: `${est.quota ? Math.min(100, (est.usage / est.quota) * 100) : 0}%` }} /></div>
          <p className="note">{kept ? t("set.kept") : t("set.notKept")}</p>
          {!kept && <Btn icon="lock" label={t("set.keep")} onClick={async () => { const ok = await persist(); setKept(ok); if (!ok) toast(t("set.keepNo")); }} />}
          <Btn icon="sparkle" label={busy ? t("set.cleaning") : t("set.clean")} disabled={busy} onClick={async () => {
            setBusy(true);
            let files = 0, bytes = 0;
            for (const p of await listProjects()) { const r = await vacuum(p.id); files += r.files; bytes += r.bytes; }
            setBusy(false);
            refresh();
            toast(t("set.cleaned", { n: files, size: fmtBytes(bytes) }));
          }} />
          <p className="note small">{t("set.cleanHelp")}</p>
        </Group>
        <Group title={t("keys.title")}><Keys /></Group>
        <Group title={t("set.about")}>
          <p className="note small">{t("set.aboutText")}</p>
        </Group>
      </div>
    </Modal>
  );
}
