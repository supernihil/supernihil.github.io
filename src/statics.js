// Small static files, bundled into the worker as text (see "rules" in wrangler.jsonc).
import style from "../public/static/style.css";
import adminCss from "../public/static/admin.css";
import adminJs from "../public/static/admin.client.js";
import favicon from "../public/static/favicon.svg";
import walkJs from "../public/static/walk.client.js";
import ghostJs from "../public/static/ghost.client.js";
import siteJs from "../public/static/site.client.js";
import tapeJs from "../public/static/tape.client.js";
import shareJs from "../public/static/share.client.js";
import secretJs from "../public/static/secret.client.js";
import statsJs from "../public/static/stats.client.js";

const files = {
  "style.css": [style, "text/css; charset=utf-8"],
  "admin.css": [adminCss, "text/css; charset=utf-8"],
  "admin.js": [adminJs, "text/javascript; charset=utf-8"],
  "favicon.svg": [favicon, "image/svg+xml"],
  "walk.js": [walkJs, "text/javascript; charset=utf-8"],
  "ghost.js": [ghostJs, "text/javascript; charset=utf-8"],
  "site.js": [siteJs, "text/javascript; charset=utf-8"],
  "tape.js": [tapeJs, "text/javascript; charset=utf-8"],
  "share.js": [shareJs, "text/javascript; charset=utf-8"],
  "secret.js": [secretJs, "text/javascript; charset=utf-8"],
  "stats.js": [statsJs, "text/javascript; charset=utf-8"],
};

// cache-busting version: hash of all static files
let h = 2166136261;
for (const [s] of Object.values(files)) for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
export const V = (h >>> 0).toString(36);

export function serveStatic(name) {
  const f = files[name];
  if (!f) return new Response("not found", { status: 404 });
  return new Response(f[0], { headers: { "content-type": f[1], "cache-control": "public, max-age=31536000, immutable" } });
}
