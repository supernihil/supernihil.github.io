// supernihil.party — one worker: public pages, media from R2, stats, admin, GitHub backup.
import { getContent, store } from "./content.js";
import { handleSubscribe, flushSignups, handleIssueApi, serveIssue } from "./newsletter.js";
import { handleDigest, spitebites } from "./digest.js";
import { serveStatic, V } from "./statics.js";
import { renderIndex, renderWork, renderInfo, renderWalk, renderNewsletter, renderTools, renderTool, renderZines, renderNotFound, renderFeed, renderSitemap } from "./render.js";
import { handleAdmin } from "./admin.js";
export { Stats } from "./stats.js";
export { Store } from "./content.js";

const ORIGIN = "https://supernihil.party";
const CONTACT_TO = "johannes.valbjorn@gmail.com";
const CONTACT_FROM = "contact@mail.supernihil.party";

async function handleContact(request, env) {
  const json = (body, status = 200) => new Response(JSON.stringify(body), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
      "x-content-type-options": "nosniff",
    },
  });
  if (request.headers.get("origin") !== ORIGIN) return json({ ok: false, message: "Invalid request." }, 403);
  const size = Number(request.headers.get("content-length") || 0);
  if (size > 8000) return json({ ok: false, message: "Message is too large." }, 413);
  let form;
  try { form = await request.formData(); }
  catch { return json({ ok: false, message: "Please complete the form and try again." }, 400); }

  // Quietly discard bots that fill the hidden honeypot.
  if (String(form.get("website") || "").trim()) return json({ ok: true });

  const name = String(form.get("name") || "").trim();
  const email = String(form.get("email") || "").trim();
  const message = String(form.get("message") || "").trim();
  if (!name || name.length > 100 || email.length > 254 ||
      !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ||
      !message || message.length > 5000) {
    return json({ ok: false, message: "Please check your name, email and message." }, 400);
  }

  const ip = request.headers.get("cf-connecting-ip") || "unknown";
  if (!(await store(env).signupAllowed(ip))) {
    return json({ ok: false, message: "Too many messages. Please try again later." }, 429);
  }

  try {
    await env.CONTACT_EMAIL.send({
      to: CONTACT_TO,
      from: CONTACT_FROM,
      replyTo: { email, name },
      subject: "New message via supernihil.party",
      text: "New message from " + name + " <" + email + ">\n\n" + message + "\n\nSent from https://supernihil.party/info",
    });
    return json({ ok: true });
  } catch (error) {
    console.error("contact email failed", error?.code || "send_error");
    return json({ ok: false, message: "The message could not be sent right now. Please try again later." }, 502);
  }
}

const BOT = /bot|crawl|spider|slurp|preview|facebookexternalhit|embedly|curl|wget|python|httpclient|headless|lighthouse|monitor/i;
const TYPES = { gif: "image/gif", jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", webp: "image/webp", svg: "image/svg+xml", mp4: "video/mp4" };

// Rendered pages are memoised per isolate until the content (or the code) changes; browsers
// revalidate with an ETag, which costs a 304 and no re-render.
const pages = new Map();
const htmlHeaders = (etag) => ({
  "content-type": "text/html; charset=utf-8",
  "cache-control": "public, max-age=30, stale-while-revalidate=86400",
  etag,
});
const html = (body, status = 200, etag) => new Response(body, { status, headers: htmlHeaders(etag) });
function page(request, content, key, render) {
  const etag = `"${content.version}-${V}"`;
  if ((request.headers.get("if-none-match") || "").includes(etag)) return new Response(null, { status: 304, headers: htmlHeaders(etag) });
  let hit = pages.get(key);
  if (!hit || hit.etag !== etag) {
    hit = { etag, body: render() };
    pages.set(key, hit);
    if (pages.size > 300) pages.delete(pages.keys().next().value);
  }
  return html(hit.body, 200, etag);
}
// /tools/secret only ever runs first-party script; nothing it handles may leave the page.
const SECRET_CSP = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-hashes' 'sha256-1jAmyYXcRq6zFldLe/GCgIDJBiOONdXjTLgEFMDnDSM='",
  "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
  "font-src https://fonts.gstatic.com",
  "img-src 'self' data:",
  "connect-src 'self'",
  "form-action 'self'",
  "base-uri 'none'",
  "frame-ancestors 'none'",
  "object-src 'none'",
].join("; ");
const redirect = (to, status = 301) => new Response(null, { status, headers: { location: to } });

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    let path = decodeURIComponent(url.pathname);

    if (url.hostname.startsWith("www.")) return redirect(`${ORIGIN}${url.pathname}${url.search}`);
    if (path === "/admin" || path.startsWith("/admin/")) return handleAdmin(request, env, url, path);
    if (path === "/api/stats") {
      if (request.method !== "GET") return new Response(null, { status: 405, headers: { allow: "GET" } });
      const days = Math.min(365, Math.max(1, Number(url.searchParams.get("days")) || 30));
      const data = await env.STATS.get(env.STATS.idFromName("global")).report(days);
      return new Response(JSON.stringify(data), { headers: {
        "content-type": "application/json; charset=utf-8",
        "cache-control": "public, max-age=300, stale-while-revalidate=900",
        "x-content-type-options": "nosniff"
      } });
    }
    if (path === "/api/contact") return request.method === "POST" ? handleContact(request, env) : new Response(null, { status: 405, headers: { allow: "POST" } });
    if (path === "/api/subscribe" && request.method === "POST") return handleSubscribe(request, env, ctx);
    if (path.startsWith("/api/newsletter/")) return handleIssueApi(request, env, path);
    if (path.startsWith("/newsletter/issue/")) return (await serveIssue(request, env, path.slice(18))) || new Response("not found", { status: 404 });
    if (path === "/api/digest") return handleDigest(request, env, ctx);
    if (path.startsWith("/assets/")) return serveMedia(request, env, path.slice(1), ctx);
    if (path.startsWith("/static/")) return serveStatic(path.slice(8));
    if (path === "/tools/chapbook") return redirect("/tools/chapbook/");
    if (path.startsWith("/tools/chapbook/")) return serveChapbook(request, env, path.slice(16), ctx);
    if (path === "/tools/flikflak") return redirect("/tools/flikflak/");
    if (path.startsWith("/tools/flikflak/")) return serveFlikflak(request, env, path.slice(16), ctx);
    // FlikFlak was first called Ståp: old links redirect, and the old service worker is replaced by one that
    // removes itself (otherwise installed copies would keep showing the old app from their cache)
    if (path === "/tools/stap/sw.js") return new Response(STAP_RETIRE_SW, { headers: { "content-type": "text/javascript; charset=utf-8", "cache-control": "no-cache" } });
    if (path === "/tools/stap" || path.startsWith("/tools/stap/")) return redirect("/tools/flikflak/");

    // old URLs: Jekyll posts, the separate works pages, the timeline, /en/
    const old = path.match(/^\/(?:[^/]+\/)*\d{4}\/\d{2}\/\d{2}\/([^/]+)\.html$/);
    if (old) return redirect(`/works/${encodeURIComponent(old[1])}`);
    if (/^\/(statiske-vaerker|levende-vaerker|timeline)\/?$/.test(path)) return redirect("/");
    if (path === "/machine") return redirect("/walk");
    if (path === "/en" || path.startsWith("/en/")) return redirect(url.pathname.slice(3) || "/");
    if (path.length > 1 && path.endsWith("/")) return redirect(url.pathname.slice(0, -1));
    if (url.search && path === "/") return redirect("/");

    let content;
    try { content = await getContent(env); }
    catch (e) { return new Response(`content unavailable: ${e.message}`, { status: 503, headers: { "retry-after": "30" } }); }

    if (path === "/feed.xml") return new Response(renderFeed(content), { headers: { "content-type": "application/rss+xml; charset=utf-8" } });
    if (path === "/sitemap.xml") return new Response(renderSitemap(content), { headers: { "content-type": "application/xml; charset=utf-8" } });
    if (path === "/robots.txt") return new Response(`User-agent: *\nDisallow: /admin\nSitemap: ${ORIGIN}/sitemap.xml\n`);

    let res;
    if (path === "/") res = page(request, content, path, () => renderIndex(content));
    else if (path === "/info") res = page(request, content, path, () => renderInfo(content));
    else if (path === "/walk") res = page(request, content, path, () => renderWalk(content));
    else if (path === "/newsletter") res = html(renderNewsletter(url.searchParams, await store(env).latestIssue()));
    else if (path === "/tools") res = page(request, content, path, () => renderTools(content));
    else if (path === "/zines") res = page(request, content, path, () => renderZines(content));
    else if (path.startsWith("/tools/")) {
      const id = path.slice(7);
      const body = renderTool(content, id);
      res = body ? page(request, content, path, () => body) : html(renderNotFound(), 404);
      if (body && (id === "secret" || id === "share")) {
        res = new Response(res.body, res);
        res.headers.set("referrer-policy", "no-referrer");
        res.headers.set("x-frame-options", "DENY");
        if (id === "secret") res.headers.set("content-security-policy", SECRET_CSP);
      }
    }
    else if (path.startsWith("/works/")) {
      const i = content.works.findIndex((w) => w.slug === path.slice(7));
      res = i < 0 ? html(renderNotFound(), 404) : page(request, content, path, () => renderWork(content, i));
    } else res = html(renderNotFound(), 404);

    if (request.method === "GET" && (res.status === 200 || res.status === 304)) ctx.waitUntil(track(request, env, url));
    return res;
  },

  // hourly: copy changed posts/pages and new media to the GitHub repo
  async scheduled(event, env, ctx) {
    ctx.waitUntil(store(env).backup());
    ctx.waitUntil(flushSignups(env));
    ctx.waitUntil(spitebites(env).catch(() => {}));   // note new Spite Bites products as they appear
  },
};

// Chapbook is a separate installable app (apps/chapbook), built with Vite and uploaded to R2 under apps/chapbook/.
// It runs entirely on the device: no analytics, nothing leaves the page.
const CHAPBOOK_CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' blob: data:",
  "media-src 'self' blob:",
  "font-src 'self'",
  "connect-src 'self' blob: data:",
  "worker-src 'self'",
  "manifest-src 'self'",
  "form-action 'none'",
  "base-uri 'self'",
  "frame-ancestors 'none'",
  "object-src 'none'",
].join("; ");
const CHAPBOOK_TYPES = { html: "text/html; charset=utf-8", js: "text/javascript; charset=utf-8", css: "text/css; charset=utf-8", json: "application/json", webmanifest: "application/manifest+json", svg: "image/svg+xml", png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", woff2: "font/woff2", woff: "font/woff" };

async function serveChapbook(request, env, rel, ctx) {
  if (request.method !== "GET" && request.method !== "HEAD") return new Response(null, { status: 405, headers: { allow: "GET, HEAD" } });
  if (!rel || !/^[\w.\-/]+$/.test(rel) || rel.includes("..")) rel = "index.html";
  const immutable = rel.startsWith("assets/");
  const cache = caches.default;
  const cacheKey = new Request(new URL(request.url).origin + "/tools/chapbook/" + rel);
  if (immutable && request.method === "GET") { const hit = await cache.match(cacheKey); if (hit) return hit; }
  let obj = await env.MEDIA.get("apps/chapbook/" + rel, { onlyIf: request.headers });
  // unknown paths inside the app get the app shell, so deep links and refreshes still open it
  if (!obj && !rel.includes(".")) { rel = "index.html"; obj = await env.MEDIA.get("apps/chapbook/index.html", { onlyIf: request.headers }); }
  if (!obj) return new Response("not found", { status: 404, headers: { "content-type": "text/plain" } });
  const ext = rel.split(".").pop().toLowerCase();
  const headers = new Headers({
    "content-type": CHAPBOOK_TYPES[ext] || "application/octet-stream",
    etag: obj.httpEtag,
    // no-transform keeps Cloudflare from injecting its analytics beacon into the app
    "cache-control": immutable ? "public, max-age=31536000, immutable" : "no-cache, no-transform",
    "x-content-type-options": "nosniff",
    "referrer-policy": "no-referrer",
  });
  if (ext === "html") {
    headers.set("content-security-policy", CHAPBOOK_CSP);
    headers.set("permissions-policy", "camera=(self), microphone=(self), geolocation=(), payment=()");
  }
  if (rel === "sw.js") headers.set("service-worker-allowed", "/tools/chapbook/");
  if (!("body" in obj)) return new Response(null, { status: 304, headers });
  const res = new Response(request.method === "HEAD" ? null : obj.body, { headers });
  if (immutable && request.method === "GET") ctx.waitUntil(cache.put(cacheKey, res.clone()));
  return res;
}

const STAP_RETIRE_SW = `self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) => e.waitUntil((async () => {
  for (const k of await caches.keys()) if (k.startsWith("stap-")) await caches.delete(k);
  await self.registration.unregister();
  for (const c of await self.clients.matchAll({ type: "window" })) c.navigate("/tools/flikflak/");
})()));`;

// FlikFlak is a separate installable app (apps/flikflak): an offline stop-motion studio, uploaded to R2 under apps/flikflak/.
// It needs cross-origin isolation (SharedArrayBuffer for threaded WASM in the AI cut-out), so every response
// carries COOP/COEP/CORP, and the CSP allows WebAssembly compilation. Nothing leaves the page, except pictures sent
// between the devices of a film shot with several cameras (only when someone pairs them).
const FLIKFLAK_CSP = [
  "default-src 'self'",
  "script-src 'self' 'wasm-unsafe-eval' blob:",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' blob: data:",
  "media-src 'self' blob:",
  "font-src 'self' data:",
  // several cameras on one film: CORVAX finds the other devices (anchor, its relay, and DNS-over-HTTPS for anchor
  // lists). Pictures then travel directly between the devices over WebRTC, or relayed when they cannot.
  "connect-src 'self' blob: data: https://corvax.sloev.workers.dev wss://corvax.sloev.workers.dev https://cloudflare-dns.com",
  "worker-src 'self' blob:",
  "manifest-src 'self'",
  "form-action 'none'",
  "base-uri 'self'",
  "frame-ancestors 'none'",
  "object-src 'none'",
].join("; ");
const FLIKFLAK_TYPES = { ...CHAPBOOK_TYPES, mjs: "text/javascript; charset=utf-8", wasm: "application/wasm", onnx: "application/octet-stream", wav: "audio/wav", jpg: "image/jpeg", ico: "image/x-icon", mp4: "video/mp4", webm: "video/webm" };

async function serveFlikflak(request, env, rel, ctx) {
  if (request.method !== "GET" && request.method !== "HEAD") return new Response(null, { status: 405, headers: { allow: "GET, HEAD" } });
  if (!rel || !/^[\w.\-/]+$/.test(rel) || rel.includes("..")) rel = "index.html";
  const immutable = rel.startsWith("assets/");
  const cache = caches.default;
  const cacheKey = new Request(new URL(request.url).origin + "/tools/flikflak/" + rel);
  if (immutable && request.method === "GET") { const hit = await cache.match(cacheKey); if (hit) return hit; }
  // video wants byte ranges (Safari asks for them before it will play)
  const ranged = request.headers.has("range") && /\.(mp4|webm|wav)$/.test(rel);
  let obj = await env.MEDIA.get("apps/flikflak/" + rel, ranged ? { range: request.headers, onlyIf: request.headers } : { onlyIf: request.headers });
  if (!obj && !rel.includes(".")) { rel = "index.html"; obj = await env.MEDIA.get("apps/flikflak/index.html", { onlyIf: request.headers }); }
  if (!obj) return new Response("not found", { status: 404, headers: { "content-type": "text/plain", "cross-origin-resource-policy": "same-origin" } });
  const ext = rel.split(".").pop().toLowerCase();
  const headers = new Headers({
    "content-type": FLIKFLAK_TYPES[ext] || "application/octet-stream",
    etag: obj.httpEtag,
    "cache-control": immutable ? "public, max-age=31536000, immutable" : "no-cache, no-transform",
    "x-content-type-options": "nosniff",
    "referrer-policy": "no-referrer",
    "cross-origin-opener-policy": "same-origin",
    "cross-origin-embedder-policy": "require-corp",
    "cross-origin-resource-policy": "same-origin",
  });
  if (ext === "html") {
    headers.set("content-security-policy", FLIKFLAK_CSP);
    headers.set("permissions-policy", "camera=(self), microphone=(self), midi=(self), geolocation=(), payment=()");
  }
  if (rel === "sw.js") headers.set("service-worker-allowed", "/tools/flikflak/");
  if (!("body" in obj)) return new Response(null, { status: 304, headers });
  if (/^(mp4|webm|wav)$/.test(ext)) headers.set("accept-ranges", "bytes");
  if (ranged && obj.range) {
    const start = obj.range.offset ?? 0;
    const end = start + (obj.range.length ?? obj.size - start) - 1;
    headers.set("content-range", `bytes ${start}-${end}/${obj.size}`);
    return new Response(request.method === "HEAD" ? null : obj.body, { status: 206, headers });
  }
  const res = new Response(request.method === "HEAD" ? null : obj.body, { headers });
  if (immutable && request.method === "GET") ctx.waitUntil(cache.put(cacheKey, res.clone()));
  return res;
}

// Media lives in R2. Range requests and conditional GETs are passed through.
async function serveMedia(request, env, key, ctx) {
  const cache = caches.default;
  const cacheable = request.method === "GET" && !request.headers.has("range");
  const cacheKey = new Request(new URL(request.url).origin + "/" + encodeURI(key));
  if (cacheable) {
    const hit = await cache.match(cacheKey);
    if (hit) return hit;
  }
  if (request.method === "HEAD") {
    const h = await env.MEDIA.head(key);
    if (!h) return new Response(null, { status: 404 });
    const headers = new Headers();
    h.writeHttpMetadata(headers);
    headers.set("content-length", String(h.size));
    headers.set("x-size", String(h.size));
    headers.set("etag", h.httpEtag);
    headers.set("cache-control", "no-cache");
    return new Response(null, { headers });
  }
  const obj = await env.MEDIA.get(key, { range: request.headers, onlyIf: request.headers });
  if (!obj) return new Response("not found", { status: 404 });
  const headers = new Headers();
  obj.writeHttpMetadata(headers);
  const ext = key.split(".").pop().toLowerCase();
  if (!headers.get("content-type")) headers.set("content-type", TYPES[ext] || "application/octet-stream");
  headers.set("etag", obj.httpEtag);
  headers.set("cache-control", "public, max-age=604800, stale-while-revalidate=2592000");
  headers.set("accept-ranges", "bytes");
  if (!("body" in obj)) return new Response(null, { status: 304, headers });
  if (obj.range && request.headers.has("range")) {
    const start = obj.range.offset ?? 0;
    const end = start + (obj.range.length ?? obj.size - start) - 1;
    headers.set("content-range", `bytes ${start}-${end}/${obj.size}`);
    return new Response(obj.body, { status: 206, headers });
  }
  const res = new Response(obj.body, { headers });
  if (cacheable && obj.size < 100e6) ctx.waitUntil(cache.put(cacheKey, res.clone()));
  return res;
}

async function track(request, env, url) {
  const ua = request.headers.get("user-agent") || "";
  if (!ua || BOT.test(ua) || request.headers.get("purpose") === "prefetch") return;
  let ref = "";
  try {
    const r = new URL(request.headers.get("referer") || "");
    if (r.hostname !== url.hostname) ref = r.hostname.replace(/^www\./, "");
  } catch {}
  const day = new Date().toISOString().slice(0, 10);
  const ip = request.headers.get("cf-connecting-ip") || "";
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`${day}|${ip}|${ua}|${env.STATS_SALT || "sn"}`));
  const visitor = [...new Uint8Array(digest).slice(0, 8)].map((b) => b.toString(16).padStart(2, "0")).join("");
  const stub = env.STATS.get(env.STATS.idFromName("global"));
  await stub.hit({
    day,
    path: decodeURIComponent(url.pathname),
    ref,
    country: request.cf?.country || "",
    device: /mobile|android|iphone|ipad/i.test(ua) ? "mobile" : "desktop",
    lang: (request.headers.get("accept-language") || "und").split(",")[0].slice(0, 16),
    visitor,
    hour: new Date().getUTCHours(),
    browser: /Edg\//.test(ua) ? "Edge" : /OPR\//.test(ua) ? "Opera" : /Firefox\//.test(ua) ? "Firefox" : /CriOS\//.test(ua) ? "Chrome iOS" : /Chrome\//.test(ua) ? "Chrome" : /Safari\//.test(ua) ? "Safari" : /MSIE|Trident/.test(ua) ? "Internet Explorer" : "Other",
    os: /Windows/.test(ua) ? "Windows" : /Android/.test(ua) ? "Android" : /iPhone|iPad|iPod/.test(ua) ? "iOS" : /Mac OS X/.test(ua) ? "macOS" : /Linux/.test(ua) ? "Linux" : "Other",
    colo: request.cf?.colo || "",
    protocol: request.cf?.httpProtocol || ""
  });
}
