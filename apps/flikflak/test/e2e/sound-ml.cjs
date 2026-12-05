// The sound shutter and AI cut-out in a real browser.
//  1. Chromium's fake microphone plays a looping clap (test/fixtures/clap-take1.wav, one clap per 1.5 s);
//     the three calibration takes each catch one.
//  2. Relaunch with the session file (claps at 1.0, 2.0, 2.4, 4.5 s and knocks at 3.0, 3.6 s, looping every
//     5.2 s): armed for two loops, FlikFlak should shoot the claps (2.4 is inside the refractory time) and not
//     the knocks: 3 shots per loop.
//  3. AI cut-out: load the fast model and export PNGs (which runs the matte pass on every frame). The AI
//     looks for people, so give it a portrait photo as the fake camera with FLIKFLAK_PORTRAIT=/path/to/photo.jpg
//     (needs ffmpeg); without one only loading and running the model is checked.
// Run: [FLIKFLAK_PORTRAIT=photo.jpg] NODE_PATH=$(npm root -g) node test/e2e/sound-ml.cjs [url]
const { chromium } = require("playwright");
const { execFileSync } = require("child_process");
const fs = require("fs");
const os = require("os");
const path = require("path");

const URL = process.argv[2] || "http://localhost:4174/tools/flikflak/";
const fx = (f) => path.join(__dirname, "..", "fixtures", f);
const profile = fs.mkdtempSync(path.join(os.tmpdir(), "flikflak-sound-"));
let failed = 0;
const check = (name, ok, detail = "") => { console.log(`${ok ? "✓" : "✗"} ${name}${detail ? "  " + detail : ""}`); if (!ok) failed++; };

const open = (wav, video) => chromium.launchPersistentContext(profile, {
  args: ["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream", `--use-file-for-fake-audio-capture=${wav}`, "--autoplay-policy=no-user-gesture-required", ...(video ? [`--use-file-for-fake-video-capture=${video}`] : [])],
  viewport: { width: 1180, height: 820 }, locale: "en-GB", permissions: ["camera", "microphone"],
});
const frames = (p) => p.evaluate(async () => (await window.__flikflak.store()).useStore.getState().project.frames.length);

(async () => {
  let ctx = await open(fx("clap-take1.wav"));
  let p = ctx.pages()[0] || (await ctx.newPage());
  const errors = [];
  const watch = (pg) => { pg.on("pageerror", (e) => errors.push(e.message)); pg.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); }); };
  watch(p);
  await p.goto(URL);
  await p.click("text=New film");
  await p.fill(".modal input", "Lyd");
  await p.keyboard.press("Enter");
  await p.waitForSelector("text=Allow the camera");
  const filmUrl = p.url();
  await p.click("button[aria-label='Settings']");
  await p.click("text=Take a picture when I clap");
  await p.click("text=Allow the camera");
  await p.waitForSelector("text=Learn my sound (3 times)", { timeout: 10000 });
  await p.click("text=Learn my sound (3 times)");
  const learned = await p.waitForSelector("text=Learn the sound again", { timeout: 15000 }).then(() => true, () => false);
  check("calibration from three claps", learned);
  await ctx.close();

  ctx = await open(fx("session-claps-knocks.wav"));
  p = ctx.pages()[0] || (await ctx.newPage());
  watch(p);
  await p.goto(filmUrl);
  await p.click("text=Allow the camera");
  await p.waitForSelector("button[aria-label='Listen for sound']", { timeout: 10000 });
  const before = await frames(p);
  await p.click("button[aria-label='Listen for sound']");
  await p.waitForTimeout(10400);
  await p.click("button[aria-label='Listen for sound']");
  await p.waitForTimeout(800);
  const shots = (await frames(p)) - before;
  // the loop can start anywhere relative to arming: 2 loops hold 6 claps (±1 at the edges), and 4 knocks
  check("claps shoot, knocks do not", shots >= 5 && shots <= 7, `${shots} shots in 10.4 s (6 claps, 4 knocks, 2 claps too soon)`);

  // AI cut-out, on a new film shot from the portrait (if given)
  const portrait = process.env.FLIKFLAK_PORTRAIT;
  if (portrait) {
    const y4m = path.join(profile, "portrait.y4m");
    execFileSync("ffmpeg", ["-loglevel", "error", "-loop", "1", "-i", portrait, "-t", "1", "-r", "10", "-vf", "scale=480:600:force_original_aspect_ratio=increase,crop=480:600", "-pix_fmt", "yuv420p", "-y", y4m]);
    await ctx.close();
    ctx = await open(fx("clap-take1.wav"), y4m);
    p = ctx.pages()[0] || (await ctx.newPage());
    watch(p);
    await p.goto(URL);
    await p.click("text=New film");
    await p.fill(".modal input", "AI");
    await p.keyboard.press("Enter");
    await p.click("text=Allow the camera");
    await p.waitForTimeout(1500);
    for (let i = 0; i < 3; i++) { await p.keyboard.press("Space"); await p.waitForTimeout(300); }
    await p.waitForTimeout(800);
  }
  await p.click("nav.modes >> text=Backdrop");
  await p.click("text=Cut the figure out");
  await p.waitForTimeout(500);
  await p.click("role=radio[name='AI']");
  await p.click("button[aria-label='Settings']");
  await p.click("text=Get AI now");
  const backend = await p.waitForSelector("text=/Running on (WASM|WebGPU)/", { timeout: 60000 }).then((e) => e.textContent(), () => null);
  check("AI model loads", !!backend, backend || "");
  const t0 = Date.now();
  const png = await p.evaluate(async () => {
    const s = await window.__flikflak.store();
    await s.flush();
    const ex = await window.__flikflak.exporter();
    const f = await ex.runExport(s.useStore.getState().project, "png", 480, () => {});
    const root = await navigator.storage.getDirectory();
    const pid = s.useStore.getState().project.id;
    let mattes = 0, sample = null;
    const dir = await (await (await (await root.getDirectoryHandle("projects")).getDirectoryHandle(pid)).getDirectoryHandle("cache")).getDirectoryHandle("mattes");
    for await (const [, h] of dir.entries()) {
      mattes++;
      if (!sample) {
        const b = new Uint8Array(await (await h.getFile()).arrayBuffer());
        const a = b.subarray(8);
        let lo = 0, hi = 0; for (const v of a) { if (v < 32) lo++; else if (v > 223) hi++; }
        sample = { fg: hi / a.length, bg: lo / a.length };
      }
    }
    const u8 = new Uint8Array(await f.arrayBuffer()); let bin = ""; for (let i = 0; i < u8.length; i += 0x8000) bin += String.fromCharCode(...u8.subarray(i, i + 0x8000));
    return { size: f.size, type: f.type, mattes, sample, b64: btoa(bin) };
  }).catch((e) => ({ error: String(e) }));
  if (process.env.DEBUG && png.b64) fs.writeFileSync("/tmp/claude-0/flikflak/ai.zip", Buffer.from(png.b64, "base64"));
  check("AI cut-out export", !png.error && png.size > 0, png.error || `${(png.size / 1024) | 0} KB zip, ${png.mattes} mattes, ${((Date.now() - t0) / 1000).toFixed(1)} s`);
  if (png.sample && portrait) check("AI matte separates figure and background", png.sample.fg > 0.3 && png.sample.bg > 0.2, `fg ${(png.sample.fg * 100).toFixed(1)}%, bg ${(png.sample.bg * 100).toFixed(1)}%`);
  check("no page errors", errors.length === 0, errors.slice(0, 3).join(" | "));
  await ctx.close();
  fs.rmSync(profile, { recursive: true, force: true });
  console.log(failed ? `\n${failed} failed` : "\nall passed");
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
