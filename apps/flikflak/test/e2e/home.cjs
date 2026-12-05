// The home screen at phone, tablet and desktop sizes, light and dark: the big button is on screen without
// scrolling, nothing sticks out sideways, every button has a name, the idea cards and Help work, and the
// cardboard-stand film plays. Run against a preview: node test/e2e/home.cjs [url]
const { chromium } = require("playwright");
const URL = process.argv[2] || "http://localhost:4174/tools/flikflak/";
(async () => {
  const b = await chromium.launch();
  let fails = 0;
  const ok = (c, what, more = "") => { console.log(`${c ? "✓" : "✗"} ${what}${more ? "  " + more : ""}`); if (!c) fails++; };
  for (const [W, H, scheme, lang] of [[360, 740, "light", "da-DK"], [390, 844, "dark", "da-DK"], [820, 1180, "light", "en-GB"], [1366, 768, "light", "da-DK"], [1366, 768, "dark", "en-GB"]]) {
    const ctx = await b.newContext({ viewport: { width: W, height: H }, colorScheme: scheme, locale: lang });
    const p = await ctx.newPage();
    const errors = [];
    p.on("pageerror", (e) => errors.push(String(e)));
    p.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
    await p.goto(URL);
    await p.waitForSelector(".cta");
    const tag = `${W}×${H} ${scheme} ${lang.slice(0, 2)}`;
    const r = await p.evaluate(() => {
      const cta = document.querySelector(".cta").getBoundingClientRect();
      const home = document.querySelector(".home");
      const unnamed = [...document.querySelectorAll("button")].filter((x) => x.offsetParent && !(x.getAttribute("aria-label") || x.textContent.trim())).length;
      return { title: document.querySelector(".hero h2").textContent, cta: [cta.top, cta.bottom, cta.height], wide: home.scrollWidth - home.clientWidth, unnamed, imgs: document.querySelectorAll("img:not([src^='blob:'])").length };
    });
    ok(r.cta[1] <= H && r.cta[0] >= 0, `${tag}: the big button is on screen without scrolling`, `${Math.round(r.cta[0])}–${Math.round(r.cta[1])} of ${H}`);
    ok(r.cta[2] >= 56, `${tag}: the big button is big`, `${Math.round(r.cta[2])} px`);
    ok(r.wide <= 0, `${tag}: nothing sticks out sideways`, r.wide > 0 ? `${r.wide} px` : "");
    ok(r.unnamed === 0, `${tag}: every button has a name`);
    ok(/levende|life/.test(r.title), `${tag}: the headline`, r.title);
    if (W === 390) {
      // Help goes to the three steps
      await p.click(".help-btn"); await p.waitForTimeout(800);
      const top = await p.evaluate(() => document.getElementById("how").getBoundingClientRect().top);
      ok(top >= 0 && top < 120, `${tag}: Help shows how it works`, `${Math.round(top)} px from the top`);
      // the stand film loads
      await p.click(".diy summary");
      const plays = await p.evaluate(() => new Promise((res) => { const v = document.querySelector(".howto-film video"); if (v.readyState >= 1) return res(v.duration); v.addEventListener("loadedmetadata", () => res(v.duration), { once: true }); v.addEventListener("error", () => res(0), { once: true }); setTimeout(() => res(0), 8000); }));
      ok(plays > 1, `${tag}: the phone-stand film loads`, `${plays.toFixed?.(1)} s`);
      // an idea card starts a film with its name filled in
      await p.click(".idea-clay");
      const name = await p.inputValue(".modal input");
      ok(name === "Ler-monstre", `${tag}: an idea card fills in the name`, name);
      await p.keyboard.press("Enter");
      await p.waitForSelector(".studio-title");
      ok((await p.textContent(".studio-title")) === "Ler-monstre", `${tag}: and makes the film`);
      await p.click('[aria-label="Tilbage"]');
      await p.waitForSelector(".films-sec");
      const back = await p.evaluate(() => ({ cta: document.querySelector(".cta").textContent, films: document.querySelectorAll(".film-card").length, filmsTop: document.querySelector(".films-sec").getBoundingClientRect().top }));
      ok(back.films === 1 && /ny film/i.test(back.cta), `${tag}: back home, the film is listed and the button says new film`, back.cta);
      ok(back.filmsTop < 844, `${tag}: a returning child sees their films without scrolling`, `${Math.round(back.filmsTop)} px`);
    }
    ok(!errors.length, `${tag}: no errors`, errors.join(" | "));
    await ctx.close();
  }
  await b.close();
  console.log(fails ? `\n${fails} failed` : "\nall passed");
  process.exit(fails ? 1 : 0);
})();
