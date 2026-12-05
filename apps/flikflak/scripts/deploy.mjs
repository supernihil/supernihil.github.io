// Uploads dist/ to R2 (supernihil-media/apps/flikflak/...). The site worker serves it at /tools/flikflak/.
import { execFile } from "node:child_process";
import { promisify } from "node:util";
const run = promisify(execFile);
import { readdirSync, statSync } from "node:fs";
import { join, relative, extname } from "node:path";
const dist = new URL("../dist/", import.meta.url).pathname;
const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".json": "application/json", ".webmanifest": "application/manifest+json", ".svg": "image/svg+xml", ".png": "image/png", ".woff2": "font/woff2", ".woff": "font/woff", ".ttf": "font/ttf", ".otf": "font/otf", ".wasm": "application/wasm", ".mjs": "text/javascript; charset=utf-8", ".onnx": "application/octet-stream", ".wav": "audio/wav" };
const files = [];
(function walk(d) { for (const f of readdirSync(d)) { const p = join(d, f); statSync(p).isDirectory() ? walk(p) : files.push(relative(dist, p)); } })(dist);
// shell files last so a half-finished upload never points at assets that are not there yet
const last = new Set(["index.html", "sw.js"]);
files.sort((a, b) => (last.has(a) ? 1 : 0) - (last.has(b) ? 1 : 0));
const cwd = new URL("../../../", import.meta.url).pathname; // repo root, where wrangler.toml lives
// the agent proxy injects the real Cloudflare credentials; wrangler just needs a token to be present
const env = { ...process.env, CLOUDFLARE_API_TOKEN: process.env.CLOUDFLARE_API_TOKEN || "dummy-token-proxy-replaces" };
const put = async (f) => {
  const type = TYPES[extname(f)] || "application/octet-stream";
  for (let attempt = 1; ; attempt++) {
    try {
      await run("npx", ["wrangler", "r2", "object", "put", `supernihil-media/apps/flikflak/${f}`, "--remote", "--file", join(dist, f), "--content-type", type], { cwd, env });
      console.log(`↑ ${f}`);
      return;
    } catch (e) { if (attempt >= 3) throw e; }
  }
};
const body = files.filter((f) => !last.has(f)), shell = files.filter((f) => last.has(f));
let i = 0;
await Promise.all(Array.from({ length: 8 }, async () => { while (i < body.length) await put(body[i++]); }));
for (const f of shell) await put(f);
console.log(`deployed ${files.length} files`);
