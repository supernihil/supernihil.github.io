// Film shapes: a portrait camera makes a portrait film, the shape can be changed in the shoot settings,
// exports follow the shape (1080p portrait = 1080×1920), and the control bars stay clean with a portrait film.
// Run against a preview: node test/e2e/shape.cjs [url]
const { chromium } = require("playwright");
const { execFileSync } = require("child_process");
const fs = require("fs"), os = require("os"), path = require("path");
const URL = process.argv[2] || "http://localhost:4174/tools/flikflak/";
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "flikflak-shape-"));
let failed = 0;
const check = (name, ok, detail = "") => { console.log(`${ok ? "✓" : "✗"} ${name}${detail ? "  " + detail : ""}`); if (!ok) failed++; };

(async () => {
  // a portrait "phone camera": 720×1280 test pattern
  const cam = path.join(tmp, "portrait.y4m");
  execFileSync("ffmpeg", ["-loglevel", "error", "-f", "lavfi", "-i", "testsrc2=size=1080x1920:rate=15:duration=2", "-pix_fmt", "yuv420p", "-y", cam]);
  const b = await chromium.launch({ args: ["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream", `--use-file-for-fake-video-capture=${cam}`] });
  const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1, isMobile: true, hasTouch: true, locale: "en-GB", permissions: ["camera", "microphone"] });
  // Chrome's fake camera crops its file to the size asked for; a phone held upright instead delivers its
  // picture turned. Drop the size request so the fake camera hands over the portrait file as it is.
  await ctx.addInitScript(() => {
    const md = navigator.mediaDevices, gum = md.getUserMedia.bind(md);
    md.getUserMedia = (c) => { if (c && typeof c.video === "object") { const v = { ...c.video }; delete v.width; delete v.height; c = { ...c, video: v }; } return gum(c); };
  });
  const p = await ctx.newPage();
  const errors = [];
  p.on("pageerror", (e) => errors.push(e.message));
  p.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
  await p.goto(URL);
  await p.click("text=New film");
  await p.fill(".modal input", "Tall");
  await p.keyboard.press("Enter");
  await p.click("text=Allow the camera");
  await p.evaluate(async () => { window.__S = await window.__flikflak.store(); });
  const size = () => p.evaluate(() => { const q = window.__S.useStore.getState().project; return `${q.width}×${q.height}`; });
  await p.waitForFunction(() => { const q = window.__S.useStore.getState().project; return q.height > q.width; }, null, { timeout: 8000 }).catch(() => {});
  check("before the first picture the film follows the camera", (await size()) === "1080×1920", await size());
  for (let i = 0; i < 4; i++) { await p.click(".shutter"); await p.waitForTimeout(350); }
  await p.waitForFunction(() => window.__S.useStore.getState().project.frames.length >= 4, null, { timeout: 10000 });
  check("portrait pictures make a portrait film", (await size()) === "1080×1920", await size());
  const box = await p.locator(".viewer-box").boundingBox();
  check("the picture on screen is portrait", box && box.height > box.width * 1.6, box ? `${Math.round(box.width)}×${Math.round(box.height)}` : "");

  // change the shape in Shoot ••• and back
  await p.click(".mode-bar .dots");
  await p.click(".seg button:has-text('Landscape')");
  check("switching to landscape", (await size()) === "1920×1080", await size());
  await p.click(".seg button:has-text('Square')");
  check("switching to square", (await size()) === "1440×1440", await size());
  await p.click(".seg button:has-text('Portrait')");
  check("and back to portrait", (await size()) === "1080×1920", await size());
  check("frames are untouched", await p.evaluate(() => window.__S.useStore.getState().project.frames.every((f) => f.w === 1080 && f.h === 1920)));
  await p.click(".mode-bar .dots");

  // export follows the shape: 480p portrait is 480 wide
  const file = await p.evaluate(async () => {
    const S = window.__S.useStore.getState();
    const f = await (await window.__flikflak.exporter()).runExport(S.project, "mp4", 480, () => {});
    return Array.from(new Uint8Array(await f.arrayBuffer()));
  });
  const mp4 = path.join(tmp, "tall.mp4");
  fs.writeFileSync(mp4, Buffer.from(file));
  const dims = execFileSync("ffprobe", ["-v", "error", "-select_streams", "v:0", "-show_entries", "stream=width,height", "-of", "csv=p=0", mp4]).toString().trim();
  check("480p portrait export is 480×854", dims === "480,854", dims);

  check("no page errors", errors.length === 0, errors.slice(0, 3).join(" | "));
  await b.close();
  console.log(failed ? `\n${failed} failed` : "\nall passed");
  process.exit(failed ? 1 : 0);
})();
