// Renders the PNG icons from icon.svg: node scripts/icons.cjs
const { chromium } = require("playwright");
const fs = require("fs");
const path = require("path");
(async () => {
  const dir = path.join(__dirname, "../public/icons");
  const svg = fs.readFileSync(path.join(dir, "icon.svg"), "utf8");
  const b = await chromium.launch();
  const p = await b.newPage();
  const shot = async (size, file, pad = 0, bg = "transparent") => {
    await p.setViewportSize({ width: size, height: size });
    const inner = size - pad * 2;
    await p.setContent(`<html><body style="margin:0;background:${bg}"><div style="padding:${pad}px">${svg.replace("<svg ", `<svg width="${inner}" height="${inner}" `)}</div></body></html>`);
    await p.screenshot({ path: path.join(dir, file), omitBackground: bg === "transparent" });
  };
  await shot(192, "icon-192.png");
  await shot(512, "icon-512.png");
  await shot(180, "apple-touch-icon.png", 0, "#ff8a3a");
  await shot(512, "maskable-512.png", 56, "#ff8a3a");
  await b.close();
})();
