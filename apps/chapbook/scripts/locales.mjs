// Builds src/locales/<code>.json from locales-src/*.txt.
// en.txt holds "key=value" lines; every other file holds just the values, one per line, in the same order.
import { readFileSync, readdirSync, writeFileSync, mkdirSync } from "node:fs";
const dir = new URL("../locales-src/", import.meta.url);
const out = new URL("../src/locales/", import.meta.url);
mkdirSync(out, { recursive: true });
const en = readFileSync(new URL("en.txt", dir), "utf8").trimEnd().split("\n").map((l) => { const i = l.indexOf("="); return [l.slice(0, i), l.slice(i + 1)]; });
const vars = (s) => (s.match(/\{\w+\}/g) || []).sort().join();
let bad = 0;
for (const f of readdirSync(dir).filter((f) => f.endsWith(".txt"))) {
  const code = f.replace(".txt", "");
  const lines = code === "en" ? en.map(([, v]) => v) : readFileSync(new URL(f, dir), "utf8").trimEnd().split("\n");
  if (lines.length !== en.length) { console.error(`${code}: ${lines.length} lines, expected ${en.length}`); bad++; continue; }
  const obj = {};
  en.forEach(([k, v], i) => {
    const s = lines[i].trim();
    if (!s || vars(s) !== vars(v)) { console.error(`${code}: line ${i + 1} (${k}) "${s}" has wrong placeholders or is empty`); bad++; }
    obj[k] = s;
  });
  writeFileSync(new URL(`${code}.json`, out), JSON.stringify(obj, null, 0) + "\n");
}
if (bad) process.exit(1);
console.log("locales ok");
