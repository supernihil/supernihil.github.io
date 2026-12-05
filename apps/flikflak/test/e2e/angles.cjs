// Two webcams on one device: add the second as a camera angle, shoot, and every frame has both pictures.
// Then a cut with a crossfade to the second angle draws without errors. Run against a preview.
const { chromium } = require("playwright");
const URL = process.argv[2] || "http://localhost:4174/tools/flikflak/";
(async () => {
  const b = await chromium.launch({ args: ["--use-fake-device-for-media-stream=device-count=2", "--use-fake-ui-for-media-stream"] });
  const ctx = await b.newContext({ viewport: { width: 1280, height: 800 }, locale: "da-DK", permissions: ["camera", "microphone"] });
  await ctx.addInitScript(() => { class F { start() {} abort() {} stop() {} } window.SpeechRecognition = window.webkitSpeechRecognition = F; });
  const p = await ctx.newPage();
  const errors = [];
  p.on("pageerror", (e) => errors.push(String(e)));
  p.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
  let fails = 0;
  const ok = (c, what) => { console.log(`${c ? "✓" : "✗"} ${what}`); if (!c) fails++; };

  await p.goto(URL);
  await p.click(".cta"); await p.fill(".modal input", "Vinkler"); await p.keyboard.press("Enter");
  await p.click("text=Giv adgang til kameraet"); await p.waitForTimeout(1200);
  await p.click('[aria-label="Indstillinger"]');
  ok(await p.isVisible("text=Kameraer"), "the settings list the cameras");
  const sel = p.locator('label.field:has-text("Tilføj et kamera") select');
  const opt = await sel.locator("option").nth(1).getAttribute("value");
  await sel.selectOption(opt);
  await p.waitForTimeout(300);
  ok(await p.isVisible("text=Kamera 2"), "a second camera is added");
  await p.keyboard.press("Escape"); await p.waitForTimeout(1500);
  if (await p.isVisible(".modal")) await p.click('.modal [aria-label="Luk"]').catch(() => {});
  for (let i = 0; i < 3; i++) { await p.click(".shutter"); await p.waitForTimeout(500); }
  await p.waitForTimeout(1000);
  const st = await p.evaluate(async () => {
    const s = await window.__flikflak.store();
    const pr = s.useStore.getState().project;
    return { angles: pr.angles.map((a) => a.id), frames: pr.frames.map((f) => Object.keys(f.shots || {})), files: pr.frames.map((f) => Object.values(f.shots || {}).map((x) => x.file)) };
  });
  ok(st.angles.length === 2, "the film has two angles");
  ok(st.frames.length === 3 && st.frames.every((k) => k.length === 1 && k[0] === st.angles[1]), `every frame has the second camera's picture (${JSON.stringify(st.frames)})`);
  const sizes = await p.evaluate(async (files) => {
    const root = await navigator.storage.getDirectory();
    const out = [];
    for (const f of files.flat()) {
      let d = root; const parts = f.split("/");
      for (const x of parts.slice(0, -1)) d = await d.getDirectoryHandle(x);
      out.push((await (await d.getFileHandle(parts.at(-1))).getFile()).size);
    }
    return out;
  }, st.files);
  ok(sizes.length === 3 && sizes.every((n) => n > 1000), `the pictures are stored (${sizes.join(", ")} bytes)`);

  // the stage shows both cameras: the second one's live video, with a tick once its picture is in
  ok(await p.locator(".stage.multi > .tile").count() === 2, "the stage shows both cameras");
  ok(await p.isVisible(".stage.multi .tile-box video") && await p.isVisible(".stage.multi .tile-ok"), "the second camera is live in its tile, with its picture in");
  await p.click('[aria-label="Alle kameraer lige store"]');
  const g = await p.$$eval(".stage.multi.grid > .tile", (ts) => ts.map((x) => Math.round(x.getBoundingClientRect().width)));
  ok(g.length === 2 && Math.abs(g[0] - g[1]) < 4, `grid: the tiles are the same size (${g.join(", ")})`);
  await p.screenshot({ path: "/tmp/claude-0/angles-grid.png" });
  await p.click('[aria-label="Ét stort billede"]');
  await p.click(".stage.multi > .tile:not(.main)");
  const f = await p.$$eval(".stage.multi.focus > .tile", (ts) => ts.map((x) => [x.classList.contains("focused"), Math.round(x.getBoundingClientRect().height)]));
  ok(f[1][0] && f[1][1] > f[0][1] * 2, `focus: the tapped camera is big (${JSON.stringify(f)})`);
  await p.screenshot({ path: "/tmp/claude-0/angles-focus.png" });
  // cut to the second angle with a crossfade on frame 2 and look at it in Film
  await p.evaluate(async (angle) => { const s = await window.__flikflak.store(); s.setCut(1, angle, "crossfade", 4); }, st.angles[1]);
  await p.click('.mode:has-text("Film")'); await p.waitForTimeout(500);
  for (const t of [0, 1, 2, 3]) { await p.evaluate(async (t) => (await window.__flikflak.store()).setT(t), t); await p.waitForTimeout(250); }
  const px = await p.evaluate(() => { const c = document.querySelector(".viewer-box canvas"); return c ? c.width * c.height : 0; });
  ok(px > 0, "the film view draws");
  // cutting by hand: on frame 3, tap camera 1, then make it a wipe
  ok(await p.locator(".timeline .tl-row.tl-camera").count() === 2, "Film shows a row per camera");
  await p.evaluate(async () => (await window.__flikflak.store()).setT(2)); await p.waitForTimeout(200);
  await p.click('.cam-pick-b:has-text("1")');
  let cut = await p.evaluate(async () => (await window.__flikflak.store()).useStore.getState().project.cut);
  ok(cut?.length === 2 && cut.some((c) => c.angle === "main"), `tapping camera 1 cuts back to it (${JSON.stringify(cut?.map((c) => c.angle))})`);
  ok(await p.locator('.cam-pick-b.on:has-text("1")').count() === 1, "camera 1 is lit");
  const seen = await p.$$eval(".timeline .tl-row.tl-camera", (rows) => rows.map((r) => [...r.querySelectorAll(".tl-frame")].map((f) => (f.classList.contains("seen") ? 1 : 0)).join("")));
  ok(seen[0] === "101" && seen[1] === "010", `the timeline lights what the film shows (${seen.join(" / ")})`);
  await p.click('[aria-label="Indstillinger"]');
  await p.click('.drawer button:has-text("Gardin")');
  cut = await p.evaluate(async () => (await window.__flikflak.store()).useStore.getState().project.cut);
  ok(cut.some((c) => c.transition === "wipe"), "the cut becomes a wipe");
  await p.click('.drawer button:has-text("Fjern klippet")');
  cut = await p.evaluate(async () => (await window.__flikflak.store()).useStore.getState().project.cut);
  ok(cut?.length === 1, "and can be removed");
  await p.click('[aria-label="Indstillinger"]');
  // one camera's film
  await p.click('.mode:has-text("Gem")'); await p.waitForTimeout(300);
  ok(await p.isVisible("text=Den klippede film"), "Save offers the edited film or one camera");
  const solo = await p.evaluate(async (angle) => { const e = await window.__flikflak.exporter(); const s = await window.__flikflak.store(); const f = await e.runExport(s.useStore.getState().project, "gif", 240, () => {}, false, angle); return f.size; }, st.angles[1]);
  ok(solo > 1000, `camera 2's film alone is saved (${solo} bytes)`);
  // removing the angle removes its pictures and its cut
  await p.evaluate(async (angle) => { const s = await window.__flikflak.store(); s.removeAngle(angle); }, st.angles[1]);
  const after = await p.evaluate(async () => { const pr = (await window.__flikflak.store()).useStore.getState().project; return { a: pr.angles.length, shots: pr.frames.some((f) => f.shots), cut: pr.cut }; });
  ok(after.a === 1 && !after.shots && !after.cut, "removing the angle removes its pictures and cuts");
  ok(!errors.length, `no errors${errors.length ? ": " + errors.join(" | ") : ""}`);
  await b.close();
  console.log(fails ? `\n${fails} failed` : "\nall passed");
  process.exit(fails ? 1 : 0);
})();
