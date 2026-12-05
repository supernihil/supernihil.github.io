// Sounds on frames: record your own, pick one from the built-in library, or bring a file (or a whole folder).
import { useRef, useState } from "react";
import { useT } from "../../i18n";
import { addClip, commit, deleteClip, findClip, select, updateClip, updateTrack, useStore } from "../../state/store";
import { ins } from "../../model/ops";
import type { AudioFx } from "../../model/types";
import { storage, P } from "../../storage/storage";
import { uid } from "../../lib/id";
import { bufferOf, playOnce, audioCtx } from "../../audio/engine";
import { SFX, renderSfx, type Sfx } from "../../audio/sfx";
import { Btn, Group, ScrollRow, Seg, Slider, Toggle, toast } from "../kit";

async function addAudioAsset(blob: Blob, name: string, ext: string) {
  const p = useStore.getState().project!;
  const id = uid();
  const path = P.audio(p.id, id, ext);
  await storage.write(path, blob);
  const buf = await bufferOf(path);
  commit(ins(["assets"], p.assets.length, { id, kind: "audio", name, file: path, mime: blob.type || "audio/" + ext, duration: buf.duration }), "add sound");
  return { id, duration: buf.duration, path };
}

/** put a sound on the timeline at the playhead; its length follows the sound */
function place(assetId: string, seconds: number, name: string) {
  const fps = useStore.getState().project!.fps;
  addClip("audio", { kind: "asset", id: assetId }, Math.max(1, Math.ceil(seconds * fps)), { volume: 1, fx: "none" }, name);
}

async function addSfx(s: Sfx) {
  const p = useStore.getState().project!;
  let a = p.assets.find((x) => x.name === "sfx:" + s.id);
  if (!a) {
    const r = await addAudioAsset(await renderSfx(s), "sfx:" + s.id, "wav");
    a = useStore.getState().project!.assets.find((x) => x.id === r.id)!;
  }
  place(a.id, a.duration || s.seconds, "sfx:" + s.id);
  playOnce(a.file).catch(() => {});
}

let folderFiles: File[] = [];

export function SoundBar() {
  const t = useT();
  const p = useStore((s) => s.project)!;
  const selected = useStore((s) => s.selected);
  const found = findClip(p, selected);
  const [rec, setRec] = useState<MediaRecorder | null>(null);
  const [secs, setSecs] = useState(0);
  const [folder, setFolder] = useState<File[]>(folderFiles);
  const file = useRef<HTMLInputElement>(null);

  async function record() {
    if (rec) { rec.stop(); return; }
    audioCtx();
    let stream: MediaStream;
    try { stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } }); }
    catch { toast(t("sound.noMic")); return; }
    const type = ["audio/webm;codecs=opus", "audio/mp4", "audio/webm"].find((x) => MediaRecorder.isTypeSupported(x)) || "";
    const r = new MediaRecorder(stream, type ? { mimeType: type } : undefined);
    const parts: Blob[] = [];
    const t0 = performance.now();
    const tick = setInterval(() => setSecs((performance.now() - t0) / 1000), 200);
    r.ondataavailable = (e) => e.data.size && parts.push(e.data);
    r.onstop = async () => {
      clearInterval(tick);
      stream.getTracks().forEach((x) => x.stop());
      setRec(null);
      setSecs(0);
      const blob = new Blob(parts, { type: r.mimeType || type });
      try {
        const a = await addAudioAsset(blob, t("sound.recording"), blob.type.includes("mp4") ? "m4a" : "webm");
        place(a.id, a.duration, t("sound.recording"));
      } catch { toast(t("sound.badFile")); }
    };
    r.start(250);
    setRec(r);
  }

  if (found && found.track.type === "audio") {
    const c = found.clip;
    const a = c.src.kind === "asset" ? p.assets.find((x) => x.id === (c.src as any).id) : undefined;
    const sfx = SFX.find((s) => a?.name === "sfx:" + s.id);
    return (
      <div className="bar-row">
        <span className="bar-title">{sfx ? `${sfx.emoji} ${t("sfx." + sfx.id)}` : a?.name}</span>
        <Btn icon="play" label={t("sound.listen")} iconOnly small onClick={() => a && playOnce(a.file, c.fx || "none")} />
        <Btn icon="trash" label={t("draw.delete")} iconOnly small tone="danger" onClick={() => deleteClip(c.id)} />
        <Btn icon="check" label={t("done")} iconOnly small onClick={() => select(null)} />
      </div>
    );
  }
  return (
    <div className="bar-col">
      <ScrollRow className="labels">
        <Btn icon={rec ? "stop" : "mic"} label={rec ? t("sound.stop", { s: secs.toFixed(1) }) : t("sound.record")} tone={rec ? "danger" : "primary"} onClick={record} className={rec ? "recording" : ""} />
        <Btn icon="upload" label={t("sound.file")} onClick={() => file.current?.click()} />
        {"showDirectoryPicker" in window && (
          <Btn icon="folder" label={t("sound.folder")} onClick={async () => {
            try {
              const dir = await (window as any).showDirectoryPicker({ mode: "read" });
              const out: File[] = [];
              for await (const h of dir.values()) if (h.kind === "file" && /\.(mp3|wav|ogg|m4a|aac|webm|flac)$/i.test(h.name)) out.push(await h.getFile());
              folderFiles = out.sort((a, b) => a.name.localeCompare(b.name));
              setFolder(folderFiles);
            } catch {}
          }} />
        )}
        <input ref={file} type="file" accept="audio/*" multiple hidden onChange={async (e) => {
          const fs = Array.from(e.target.files || []); e.target.value = "";
          for (const f of fs) {
            try { const a = await addAudioAsset(f, f.name, (f.name.split(".").pop() || "audio").toLowerCase()); place(a.id, a.duration, f.name); }
            catch { toast(t("sound.badFile")); }
          }
        }} />
      </ScrollRow>
      <ScrollRow className="sfx-row" role="toolbar" aria-label={t("sound.library")}>
        {SFX.map((s) => (
          <button key={s.id} className="sfx" onClick={() => addSfx(s)} title={t("sfx." + s.id)} aria-label={t("sound.addSfx", { name: t("sfx." + s.id) })}>
            <span aria-hidden>{s.emoji}</span><small>{t("sfx." + s.id)}</small>
          </button>
        ))}
        {folder.map((f) => (
          <button key={f.name} className="sfx file" onClick={async () => { try { const a = await addAudioAsset(f, f.name, (f.name.split(".").pop() || "audio").toLowerCase()); place(a.id, a.duration, f.name); } catch { toast(t("sound.badFile")); } }}>
            <span aria-hidden>🎵</span><small>{f.name.replace(/\.[^.]+$/, "")}</small>
          </button>
        ))}
      </ScrollRow>
    </div>
  );
}

export function SoundSettings() {
  const t = useT();
  const p = useStore((s) => s.project)!;
  const selected = useStore((s) => s.selected);
  const found = findClip(p, selected);
  if (!found || found.track.type !== "audio") return <p className="note">{t("sound.pick")}</p>;
  const { clip: c, track } = found;
  const a = c.src.kind === "asset" ? p.assets.find((x) => x.id === (c.src as any).id) : undefined;
  const up = (x: any, key: string) => updateClip(c.id, x, key, key + ":" + c.id);
  const fx = (c.fx || "none") as AudioFx;
  return (
    <div className="settings">
      <Group title={t("sound.voice")}>
        <Seg<AudioFx> label={t("sound.effect")} value={fx} onChange={(v) => { up({ fx: v }, "fx"); if (a) playOnce(a.file, v).catch(() => {}); }}
          options={[{ value: "none", label: t("fx.none") }, { value: "robot", label: t("fx.robot") }, { value: "alien", label: t("fx.alien") }, { value: "echo", label: t("fx.echo") }]} />
      </Group>
      <Group title={t("sound.level")}>
        <Slider label={t("sound.volume")} value={Math.round((c.volume ?? 1) * 100)} min={0} max={200} step={5} onChange={(v) => up({ volume: v / 100 }, "vol")} format={(v) => `${v}%`} />
        <Slider label={t("sound.fadeIn")} value={c.fadeIn || 0} min={0} max={3} step={0.1} onChange={(v) => up({ fadeIn: v }, "fin")} format={(v) => `${v.toFixed(1)}s`} />
        <Slider label={t("sound.fadeOut")} value={c.fadeOut || 0} min={0} max={3} step={0.1} onChange={(v) => up({ fadeOut: v }, "fout")} format={(v) => `${v.toFixed(1)}s`} />
        <Toggle label={t("sound.mute")} value={!!track.muted} onChange={(v) => updateTrack(track.id, { muted: v }, "mute")} />
      </Group>
      {a?.duration !== undefined && (
        <Group title={t("sound.length")}>
          <Btn icon="hold" label={t("sound.fullLength", { s: a.duration.toFixed(1) })} onClick={() => up({ len: Math.max(1, Math.ceil(((a.duration! - c.offset) / (c.speed || 1)) * p.fps)) }, "len")} />
        </Group>
      )}
    </div>
  );
}
