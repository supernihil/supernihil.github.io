// End-to-end check against a running preview (npm run build && npx vite preview --port 4174):
//   isolation, offline reload, 30 shots with the fake camera (p99 latency), cut-out, a video layer,
//   a sound effect, then MP4 (checked with ffprobe), GIF and a GPU-vs-CPU blend comparison.
// Run: NODE_PATH=$(npm root -g) node test/e2e/e2e.cjs [url]
const { chromium } = require("playwright");
const { execFileSync } = require("child_process");
const fs = require("fs");
const os = require("os");
const path = require("path");

const URL = process.argv[2] || "http://localhost:4174/tools/flikflak/?sw";
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "flikflak-e2e-"));
let failed = 0;
const check = (name, ok, detail = "") => { console.log(`${ok ? "✓" : "✗"} ${name}${detail ? "  " + detail : ""}`); if (!ok) failed++; };

(async () => {
  // a short overlay video: 2 s of a moving test pattern
  const clip = path.join(tmp, "overlay.mp4");
  execFileSync("ffmpeg", ["-loglevel", "error", "-f", "lavfi", "-i", "testsrc=size=320x240:rate=24:duration=2", "-pix_fmt", "yuv420p", "-c:v", "libx264", "-y", clip]);

  const b = await chromium.launch({ args: ["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream"] });
  const ctx = await b.newContext({ viewport: { width: 1180, height: 820 }, locale: "en-GB", permissions: ["camera", "microphone"], acceptDownloads: true });
  // a stand-in speech recogniser, so the test can "say" things: window.__say("frame")
  await ctx.addInitScript(() => {
    class FakeSR { constructor() { window.__sr = this; this.results = []; } start() { setTimeout(() => this.onstart && this.onstart(), 0); } abort() {} stop() {} }
    window.SpeechRecognition = window.webkitSpeechRecognition = FakeSR;
    window.__say = (text) => { const r = window.__sr; const res = [{ transcript: text }]; res.isFinal = true; r.results.push(res); r.onresult({ resultIndex: r.results.length - 1, results: r.results }); };
  });
  const p = await ctx.newPage();
  const errors = [];
  p.on("pageerror", (e) => errors.push(e.message));
  const infos = [];
  p.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); else infos.push(m.text()); });

  await p.goto(URL);
  await p.waitForSelector("text=New film");
  check("cross-origin isolated", await p.evaluate(() => crossOriginIsolated));
  // ?render=2d forces the fallback compositor (machines where WebGL2 is missing or broken)
  const want2d = URL.includes("render=2d");

  // offline: wait for the service worker to take over, then reload with the network off
  await p.evaluate(() => navigator.serviceWorker.ready);
  await p.reload();
  await p.waitForFunction(() => !!navigator.serviceWorker.controller, null, { timeout: 15000 });
  await ctx.setOffline(true);
  await p.reload();
  const offlineOk = await p.waitForSelector("text=New film", { timeout: 8000 }).then(() => true, () => false);
  check("loads offline", offlineOk);
  await ctx.setOffline(false);

  // a new film asks only for its name
  await p.click("text=New film");
  await p.fill(".modal input", "E2E");
  await p.keyboard.press("Enter");
  await p.waitForSelector("text=Allow the camera");
  check("camera card instead of an empty frame", await p.locator(".cam-card").isVisible() && !(await p.locator(".viewer-canvas").isVisible()));
  await p.evaluate(async () => { window.__S = await window.__flikflak.store(); window.__flikflakTiming = []; });
  await p.click("text=Allow the camera");
  await p.waitForTimeout(1500);
  for (let i = 0; i < 30; i++) { await p.keyboard.press("Space"); await p.waitForTimeout(300); }
  await p.waitForFunction(() => window.__S.useStore.getState().project.frames.length >= 30, null, { timeout: 15000 });
  const lat = await p.evaluate(async () => (await window.__flikflak.store()).useStore.getState().latencies);
  const sorted = [...lat].sort((a, b) => a - b);
  const p99 = sorted[Math.min(sorted.length - 1, Math.ceil(sorted.length * 0.99) - 1)];
  if (process.env.DEBUG) console.log(JSON.stringify(await p.evaluate(() => window.__flikflakTiming.map((x) => Object.fromEntries(Object.entries(x).map(([k, v]) => [k, Math.round(v)]))))));
  check("30 frames shot", lat.length >= 30, `${lat.length}`);
  check("capture p99 < 120 ms", p99 < 120, `p99 ${Math.round(p99)} ms, median ${Math.round(sorted[sorted.length >> 1])} ms`);

  // voice: FRAME takes a picture, FORTRYD undoes it
  await p.click("button[aria-label='Voice control']");
  await p.waitForSelector(".voice-chip");
  await p.evaluate(() => window.__say("okay FRAME"));
  const voiced = await p.waitForFunction(() => window.__S.useStore.getState().project.frames.length === 31, null, { timeout: 5000 }).then(() => true, () => false);
  check("voice: FRAME takes a picture", voiced);
  await p.evaluate(() => window.__say("fortryd"));
  const undone = await p.waitForFunction(() => window.__S.useStore.getState().project.frames.length === 30, null, { timeout: 5000 }).then(() => true, () => false);
  check("voice: FORTRYD undoes it", undone);
  await p.evaluate(() => window.__say("hello there"));
  await p.waitForTimeout(400);
  check("voice: other words do nothing", await p.evaluate(() => window.__S.useStore.getState().project.frames.length === 30));
  await p.click("button[aria-label='Stop voice control']");

  // the live view keeps moving after shots (phones freeze a <video> that is not in the page)
  const a = await p.locator(".viewer-canvas").screenshot();
  await p.waitForTimeout(700);
  const b2 = await p.locator(".viewer-canvas").screenshot();
  check("live view keeps updating after shooting", !a.equals(b2));
  check("camera video is in the page", await p.evaluate(() => !!document.querySelector(".viewer-box video")));

  // cut the figure out (the fake camera shows a green field, so auto should choose the colour key)
  await p.click("nav.modes >> text=Backdrop");
  await p.click("text=Cut the figure out");
  await p.waitForFunction(() => !!window.__S.useStore.getState().project.matte.decided, null, { timeout: 20000 });
  const decided = await p.evaluate(async () => (await window.__flikflak.store()).useStore.getState().project.matte.decided.source);
  check("auto cut-out decided", !!decided, decided);

  // a video layer and a sound effect
  await p.click("nav.modes >> text=Text");
  await p.evaluate(async () => (await window.__flikflak.store()).setT(0));
  const [chooser] = await Promise.all([p.waitForEvent("filechooser"), p.click(".mode-bar >> text=Video")]);
  await chooser.setFiles(clip);
  await p.waitForFunction(() => window.__S.useStore.getState().project.tracks.some((t) => t.type === "overlay-video"), null, { timeout: 15000 });
  check("video layer added", true);
  await p.click("nav.modes >> text=Sound");
  await p.evaluate(async () => { const s = await window.__flikflak.store(); s.select(null); s.setT(0); });
  await p.click("button[aria-label='Add Boing']");
  await p.waitForFunction(() => window.__S.useStore.getState().project.tracks.some((t) => t.type === "audio" && t.clips.length), null, { timeout: 10000 });
  check("sound effect added", true);

  if (process.env.DEBUG) console.log(await p.evaluate(async () => { const pr = (await window.__flikflak.store()).useStore.getState().project; return JSON.stringify({ a: pr.assets, t: pr.tracks.filter((t) => t.type === "audio") }); }));
  // MP4 via the export worker
  const mp4 = await p.evaluate(async () => {
    const s = await window.__flikflak.store();
    await s.flush();
    const ex = await window.__flikflak.exporter();
    const f = await ex.runExport(s.useStore.getState().project, "mp4", 480, () => {});
    const u8 = new Uint8Array(await f.arrayBuffer());
    let bin = ""; for (let i = 0; i < u8.length; i += 0x8000) bin += String.fromCharCode(...u8.subarray(i, i + 0x8000));
    return { b64: btoa(bin), dur: s.useStore.getState().project };
  }).catch((e) => ({ error: String(e) }));
  if (mp4.error) check("mp4 export", false, mp4.error);
  else {
    const out = path.join(tmp, "film.mp4");
    fs.writeFileSync(out, Buffer.from(mp4.b64, "base64"));
    const proj = mp4.dur;
    const expectFrames = proj.frames.reduce((n, f) => n + f.hold, 0);
    const info = JSON.parse(execFileSync("ffprobe", ["-v", "error", "-count_frames", "-show_streams", "-show_format", "-of", "json", out]).toString());
    const v = info.streams.find((s) => s.codec_type === "video");
    const a = info.streams.find((s) => s.codec_type === "audio");
    check("mp4 has video", !!v, v && `${v.codec_name} ${v.width}×${v.height}`);
    check("mp4 frame count", v && +v.nb_read_frames === expectFrames, `${v?.nb_read_frames} / ${expectFrames}`);
    const dur = +info.format.duration, want = expectFrames / proj.fps;
    check("mp4 duration", Math.abs(dur - want) < 0.15, `${dur.toFixed(2)} s / ${want.toFixed(2)} s`);
    check("mp4 has audio", !!a, a && `${a.codec_name} ${a.sample_rate} Hz`);
    fs.copyFileSync(out, "/tmp/claude-0/flikflak/e2e.mp4");
  }

  // resumable: cancel after the frame-25 checkpoint, then continue from it
  const resume = await p.evaluate(async () => {
    const s = await window.__flikflak.store();
    const ex = await window.__flikflak.exporter();
    const pr = s.useStore.getState().project;
    let cancelledAt = -1, t0 = 0;
    const err = await ex.runExport(pr, "mp4", 720, (x) => {
      if (x.stage === "encode" && x.done >= 27 && cancelledAt < 0) { cancelledAt = x.done; t0 = performance.now(); ex.cancelExport("mp4", 720); }
    }).then(() => null, (e) => String(e?.message || e));
    const stopMs = performance.now() - t0;
    const cp = await ex.checkpointOf(pr.id, "mp4", 720);
    let first = -1;
    const f = await ex.runExport(pr, "mp4", 720, (x) => { if (x.stage === "encode" && first < 0) first = x.done; });
    const u8 = new Uint8Array(await f.arrayBuffer());
    let bin = ""; for (let i = 0; i < u8.length; i += 0x8000) bin += String.fromCharCode(...u8.subarray(i, i + 0x8000));
    return { err, cancelledAt, stopMs, cp: cp?.frame, first, b64: btoa(bin) };
  }).catch((e) => ({ error: String(e) }));
  if (resume.error) check("resumable export", false, resume.error);
  else {
    check("cancel stops the render", !!resume.err && resume.stopMs < 1500, `cancelled at ${resume.cancelledAt} (${resume.err}), stopped in ${Math.round(resume.stopMs)} ms`);
    check("checkpoint kept", resume.cp === 25, `frame ${resume.cp}`);
    check("render resumes from it", resume.first >= 25, `first progress at ${resume.first}`);
    const out = path.join(tmp, "resumed.mp4");
    fs.writeFileSync(out, Buffer.from(resume.b64, "base64"));
    const info = JSON.parse(execFileSync("ffprobe", ["-v", "error", "-count_frames", "-show_streams", "-of", "json", out]).toString());
    const v = info.streams.find((x) => x.codec_type === "video");
    check("resumed mp4 is whole", +v.nb_read_frames === 30 && info.streams.some((x) => x.codec_type === "audio"), `${v.nb_read_frames} frames, ${v.width}×${v.height}`);
  }

  const gif = await p.evaluate(async () => {
    const s = await window.__flikflak.store();
    const ex = await window.__flikflak.exporter();
    const f = await ex.runExport(s.useStore.getState().project, "gif", 480, () => {});
    const h = new Uint8Array(await f.slice(0, 6).arrayBuffer());
    return { size: f.size, head: String.fromCharCode(...h) };
  }).catch((e) => ({ error: String(e) }));
  check("gif export", gif.head === "GIF89a", gif.error || `${(gif.size / 1024) | 0} KB`);

  // GPU blend modes against the CPU reference (model/blend.ts): a half-transparent layer over an opaque one
  const parity = await p.evaluate(async () => {
    const { Compositor } = await window.__flikflak.gl();
    const { flatten, premultiply } = await window.__flikflak.blend();
    const c = new Compositor(new OffscreenCanvas(4, 4));
    const hex = (x) => "#" + x.map((v) => Math.round(v * 255).toString(16).padStart(2, "0")).join("");
    const cases = [[[0.2, 0.5, 0.9], [0.9, 0.4, 0.1]], [[0.8, 0.8, 0.2], [0.1, 0.3, 0.6]], [[1, 1, 1], [0.5, 0.5, 0.5]]];
    let worst = 0, where = "";
    for (const mode of ["normal", "screen", "multiply", "add"]) for (const [d, s] of cases) for (const op of [1, 0.6, 0.25]) {
      const node = (color, opacity, blend) => ({ key: color + blend, source: { kind: "solid", color }, cx: 2, cy: 2, scale: 1, rot: 0, flipX: false, fill: true, opacity, blend, matte: null, lightWrap: 0 });
      c.draw([node(hex(d), 1, "normal"), node(hex(s), op, mode)], [{}, {}], 4, 4, "export");
      const got = Array.from(c.read().subarray(0, 4));
      const dq = d.map((v) => Math.round(v * 255) / 255), sq = s.map((v) => Math.round(v * 255) / 255);
      const want = flatten([{ px: premultiply([...dq, 1]), mode: "normal", opacity: 1 }, { px: premultiply([...sq, 1]), mode, opacity: op }]).map((v) => v * 255);
      for (let i = 0; i < 3; i++) { const e = Math.abs(got[i] - want[i]); if (e > worst) { worst = e; where = `${mode} op ${op}: gpu ${got.slice(0, 3)} cpu ${want.slice(0, 3).map(Math.round)}`; } }
    }
    return { worst, where };
  });
  check("GPU blends match CPU reference (±2/255)", parity.worst <= 2, `worst ${parity.worst.toFixed(2)} ${parity.where}`);

  // a wipe draws the new angle only inside its rectangle, on both compositors
  const wipe = await p.evaluate(async () => {
    const { Compositor } = await window.__flikflak.gl();
    const { Compositor2D } = await window.__flikflak.canvas2d();
    const node = (color, clip) => ({ key: color, source: { kind: "solid", color }, cx: 4, cy: 2, scale: 1, rot: 0, flipX: false, fill: true, opacity: 1, blend: "normal", matte: null, lightWrap: 0, clip });
    const out = {};
    for (const [name, C] of [["webgl", Compositor], ["2d", Compositor2D]]) {
      let c; try { c = new C(new OffscreenCanvas(8, 4)); } catch { continue; }
      c.draw([node("#ff0000"), node("#0000ff", [0, 0, 4, 4])], [{}, {}], 8, 4, "export");
      const d = c.read(), at = (x, y) => Array.from(d.subarray((y * 8 + x) * 4, (y * 8 + x) * 4 + 3)).join(",");
      out[name] = [at(1, 1), at(6, 2)];
    }
    return out;
  });
  check("a wipe shows the new angle only inside its edge", Object.values(wipe).length > 0 && Object.values(wipe).every(([l, r]) => l === "0,0,255" && r === "255,0,0"), JSON.stringify(wipe));

  // the real buttons: Make the film, then the player plays it and Share / save hands over a file.
  // (The export folder is cleaned up as soon as the film is shown; the film must not go with it.)
  await p.click(`.mode:has-text("Save")`);
  await p.click(`.format:has-text("Video")`);
  await p.click("text=Make the film");
  await p.waitForSelector(".result-video", { timeout: 120000 });
  await p.waitForTimeout(1500); // the clean-up runs right after
  const plays = await p.evaluate(() => new Promise((res) => {
    const v = document.querySelector(".result-video");
    const done = (ok) => res(ok && v.duration > 0 ? v.duration : 0);
    if (v.readyState >= 1) return done(true);
    v.addEventListener("loadedmetadata", () => done(true), { once: true });
    v.addEventListener("error", () => done(false), { once: true });
    v.load();
    setTimeout(() => done(false), 8000);
  }));
  check("made film plays in the page", plays > 0, plays ? `${plays.toFixed(2)} s` : "player could not load it");
  const [dl] = await Promise.all([p.waitForEvent("download", { timeout: 10000 }).catch(() => null), p.click("text=Share / save")]);
  const saved = dl ? fs.statSync(await dl.path()).size : 0;
  check("Share / save gives the film", saved > 1000, dl ? `${dl.suggestedFilename()} ${Math.round(saved / 1024)} KB` : "nothing came out");

  const drew = infos.find((t) => t.includes("drawing with")) || "";
  check(`draws with ${want2d ? "the 2D canvas" : "WebGL2"}`, want2d ? drew.includes("2D") : drew.includes("WebGL2"), drew.replace("[flikflak] ", ""));
  check("no page errors", errors.length === 0, errors.slice(0, 3).join(" | "));
  await b.close();
  fs.rmSync(tmp, { recursive: true, force: true });
  console.log(failed ? `\n${failed} failed` : "\nall passed");
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
