// Layout check: at phone, tablet and laptop sizes, nothing in a mode's control bar overlaps another control,
// sticks out of the bar, or is cut off without a fade, and the picture stays inside the stage.
// Run against a preview: node test/e2e/bars.cjs [url]
// Sizes: phones upright and sideways, a tablet and a laptop; each with a landscape and a portrait film.
const { chromium } = require("playwright");
const { execFileSync } = require("child_process");
const fs = require("fs"), os = require("os"), path = require("path");
const URL = process.argv[2] || "http://localhost:4174/tools/flikflak/";
const SHOTS = fs.mkdtempSync(path.join(os.tmpdir(), "flikflak-bars-"));
const TALL = path.join(SHOTS, "tall.y4m");
execFileSync("ffmpeg", ["-loglevel", "error", "-f", "lavfi", "-i", "testsrc2=size=1080x1920:rate=10:duration=1", "-pix_fmt", "yuv420p", "-y", TALL]);
(async () => {
  let total = 0;
  for (const film of ["landscape", "portrait"])
  for (const [W, H] of [[360, 800], [412, 915], [844, 390], [820, 1180], [1366, 768]]) {
  const b = await chromium.launch({ args: ["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream", ...(film === "portrait" ? [`--use-file-for-fake-video-capture=${TALL}`] : [])] });
  const ctx = await b.newContext({ viewport: { width: W, height: H }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, locale: "da-DK", permissions: ["camera", "microphone"] });
  await ctx.addInitScript(() => { class F { start() {} abort() {} stop() {} } window.SpeechRecognition = window.webkitSpeechRecognition = F; });
  // a portrait film: the fake camera hands over its upright picture as a phone does (see shape.cjs)
  if (film === "portrait") await ctx.addInitScript(() => {
    const md = navigator.mediaDevices, gum = md.getUserMedia.bind(md);
    md.getUserMedia = (c) => { if (c && typeof c.video === "object") { const v = { ...c.video }; delete v.width; delete v.height; c = { ...c, video: v }; } return gum(c); };
  });
  const p = await ctx.newPage();
  await p.goto(URL);
  await p.click("text=Ny film"); await p.fill(".modal input", "Foo"); await p.keyboard.press("Enter");
  await p.click("text=Giv adgang til kameraet"); await p.waitForTimeout(1200);
  for (let i = 0; i < 8; i++) { await p.click(".shutter"); await p.waitForTimeout(250); }
  let bad = 0;
  for (const mode of ["Optag", "Film", "Tekst", "Baggrund", "Lyd", "Gem"]) {
    await p.click(`.mode:has-text("${mode}")`); await p.waitForTimeout(500);
    if (mode === "Film") { await p.locator(".tl-frame").nth(3).click().catch(() => {}); await p.waitForTimeout(300); }
    const issues = await p.evaluate(() => {
      const out = [], bar = document.querySelector(".mode-bar"); if (!bar) return out;
      const br = bar.getBoundingClientRect();
      const name = (e) => e.getAttribute("aria-label") || e.textContent.trim();
      const vis = (e) => { // visible part of e, after clipping by scrolling ancestors
        let r = e.getBoundingClientRect(), L = r.left, R = r.right, T = r.top, B = r.bottom, a = e.parentElement;
        while (a && a !== document.body) {
          const s = getComputedStyle(a);
          if (s.overflowX !== "visible") { const q = a.getBoundingClientRect(); L = Math.max(L, q.left); R = Math.min(R, q.right); T = Math.max(T, q.top); B = Math.min(B, q.bottom); }
          a = a.parentElement;
        }
        return { L, R, T, B, cut: R - L < r.width - 1, w: R - L };
      };
      const els = [...bar.querySelectorAll(".btn, .counter, .hold b, .shutter, .toggle, .sfx, .seg")].filter((e) => e.offsetParent);
      const V = els.map((e) => ({ e, v: vis(e) })).filter((x) => x.v.w > 0);
      for (const { e, v } of V) {
        if (v.L < br.left - 1 || v.R > br.right + 1 || v.B > br.bottom + 1 || v.T < br.top - 1) out.push(`outside bar: ${name(e)}`);
        if (v.cut) { const row = e.closest(".scroll"); if (!row || !(row.hasAttribute("data-more-r") || row.hasAttribute("data-more-l"))) out.push(`cut without fade: ${name(e)}`); }
        for (const o of V) if (o.e !== e && !o.e.contains(e) && !e.contains(o.e)) { const q = o.v; if (v.L < q.R - 1 && q.L < v.R - 1 && v.T < q.B - 1 && q.T < v.B - 1) out.push(`overlap: ${name(e)} / ${name(o.e)}`); }
      }
      const st = document.querySelector(".stage").getBoundingClientRect(), vb = document.querySelector(".viewer-box")?.getBoundingClientRect();
      if (vb && vb.width && (vb.left < st.left - 1 || vb.right > st.right + 1)) out.push(`picture outside stage: ${Math.round(vb.left)}..${Math.round(vb.right)} of ${Math.round(st.left)}..${Math.round(st.right)}`);
      return [...new Set(out)];
    });
    bad += issues.length;
    if (issues.length) console.log(`✗ ${film} film, ${W}×${H} ${mode}`, issues);
    await p.screenshot({ path: path.join(SHOTS, `${film}-${W}x${H}-${mode}.png`) });
  }
  console.log(`${bad ? "✗" : "✓"} ${film} film at ${W}×${H}${bad ? `: ${bad} issues` : ""}`);
  total += bad;
  await b.close();
  }
  console.log(total ? `\n${total} layout issues (screenshots in ${SHOTS})` : "\nall passed");
  process.exit(total ? 1 : 0);
})();
