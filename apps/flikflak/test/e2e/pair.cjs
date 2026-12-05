// A phone joins a film as a camera with the three words, over the real CORVAX network: five shutter presses on the
// director give five frames with both pictures; the camera's own shutter fires every camera too; after a reload the
// camera comes back without a new code. Two browsers, so two separate devices. Run against a preview.
const { chromium } = require("playwright");
const URL = process.argv[2] || "http://localhost:4174/tools/flikflak/";
(async () => {
  const args = ["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream"];
  const bd = await chromium.launch({ args });
  const bc = await chromium.launch({ args });
  const mk = async (b, vp) => {
    const ctx = await b.newContext({ viewport: vp, locale: "da-DK", permissions: ["camera", "microphone"] });
    await ctx.addInitScript(() => { class F { start() {} abort() {} stop() {} } window.SpeechRecognition = window.webkitSpeechRecognition = F; });
    const p = await ctx.newPage();
    p.on("pageerror", (e) => errors.push(String(e)));
    p.on("console", (m) => { if (m.type() === "error" && !/ICE|WebSocket|relay/i.test(m.text())) errors.push(m.text()); });
    return p;
  };
  const errors = [];
  let fails = 0;
  const ok = (c, what) => { console.log(`${c ? "✓" : "✗"} ${what}`); if (!c) fails++; };
  const until = async (p, fn, arg, ms = 30000) => { try { await p.waitForFunction(fn, arg, { timeout: ms, polling: 250 }); return true; } catch { return false; } };
  const project = (p) => p.evaluate(async () => (await window.__flikflak.store()).useStore.getState().project);

  const d = await mk(bd, { width: 1280, height: 800 });
  const c = await mk(bc, { width: 390, height: 844 });
  await d.goto(URL);
  await d.click(".cta"); await d.fill(".modal input", "To kameraer"); await d.keyboard.press("Enter");
  await d.click("text=Giv adgang til kameraet"); await d.waitForTimeout(1200);
  await d.click('.shoot-row [aria-label="Forbind en telefon"]'); // one tap next to the shutter
  ok(await until(d, () => document.querySelector(".pair-words")), "the director shows a code");
  const words = await d.$$eval(".pair-words b", (bs) => bs.map((b) => b.textContent));
  ok(words.length === 3 && await d.isVisible(".pair-qr svg"), `three words and a QR code (${words.join(" ")})`);

  // the camera opens the QR code's link
  await c.goto(`${URL}#/join/${words.join(".")}`);
  ok(await c.inputValue(".pair-input") === words.join(" "), "the link fills in the words");
  // with the camera already allowed, the link connects by itself; otherwise one tap
  await c.waitForTimeout(500);
  if (await c.isEnabled(".join-card button[type=submit]").catch(() => false)) await c.click(".join-card button[type=submit]");
  ok(await until(c, () => document.querySelector(".cam-chip.on"), null, 45000), "the camera joins the film");
  ok(await until(d, () => document.querySelector(".angle-list .dot.on")), "the director sees the camera online");
  const pr0 = await project(d);
  ok(pr0.angles.length === 2 && pr0.angles[1].from.kind === "peer" && !!pr0.multicam, "the film has a paired angle and is a multi-camera film");
  const peer = pr0.angles[1].id;
  await d.click("text=Luk koden").catch(() => {});
  await d.click('[aria-label="Indstillinger"]');
  await d.waitForTimeout(1500); // a few clock samples

  for (let i = 0; i < 5; i++) { await d.click(".shutter"); await d.waitForTimeout(900); }
  await until(d, async (a) => { const s = (await window.__flikflak.store()).useStore.getState().project; return s.frames.length === 5 && s.frames.every((f) => f.shots && f.shots[a]); }, peer);
  const pr = await project(d);
  const have = pr.frames.map((f) => !!f.shots?.[peer]);
  ok(pr.frames.length === 5 && have.every(Boolean), `five frames, each with the camera's picture (${have.map(Number).join("")})`);
  const spread = pr.frames.map((f) => Math.abs(f.shots[peer].at - f.at));
  ok(spread.every((x) => x < 1500), `the pictures were taken together (${spread.join(", ")} ms apart incl. storing)`);
  ok(await c.$eval(".shutter-count", (e) => e.textContent) === "5", "the camera counted five pictures");

  // the camera's own shutter asks the director to shoot
  await c.click(".shutter");
  ok(await until(d, async (a) => { const s = (await window.__flikflak.store()).useStore.getState().project; return s.frames.length === 6 && !!s.frames[5].shots?.[a]; }, peer), "the camera's shutter fires every camera");

  // after a reload the camera finds its film again without a code
  await c.goto(`${URL}#/cam`); await c.reload();
  ok(await c.isVisible(".cam-saved button"), "the camera remembers the film");
  await c.click(".cam-saved button >> nth=0");
  ok(await until(c, () => document.querySelector(".cam-chip.on"), null, 45000), "and joins again without a code");
  ok((await project(d)).angles.length === 2, "as the same angle");

  ok(!errors.length, `no errors${errors.length ? ": " + errors.join(" | ") : ""}`);
  await bd.close(); await bc.close();
  console.log(fails ? `${fails} failed` : "all passed");
  process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
