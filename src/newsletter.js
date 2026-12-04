// Newsletter signups. Every signup is stored in the Store Durable Object first (so nothing is
// lost), then forwarded to Audienceful (POST https://api.audienceful.com/v2/people) when the
// AUDIENCEFUL_API_KEY secret is set. Queued signups are retried by the hourly cron.
import { store } from "./content.js";

const EMAIL = /^[^\s@<>()[\],;:"]{1,64}@[^\s@<>()[\],;:"]{1,190}\.[a-z]{2,24}$/i;

export async function forwardSignup(env, email) {
  if (!env.AUDIENCEFUL_API_KEY) return { ok: false, error: "AUDIENCEFUL_API_KEY not set" };
  const r = await fetch("https://api.audienceful.com/v2/people", {
    method: "POST",
    headers: { "content-type": "application/json", "x-api-key": env.AUDIENCEFUL_API_KEY },
    // trigger_automations: without it Audienceful never enrolls API-added contacts in the welcome automation
    body: JSON.stringify({ email, tags: ["website signup"], trigger_automations: true }),
  });
  if (r.ok) return { ok: true };
  return { ok: false, error: `Audienceful ${r.status}: ${(await r.text()).slice(0, 200)}` };
}

export async function flushSignups(env) {
  if (!env.AUDIENCEFUL_API_KEY) return { skipped: "no key" };
  const st = store(env);
  const pending = await st.pendingSignups();
  let sent = 0;
  for (const { email } of pending.slice(0, 40)) {
    const res = await forwardSignup(env, email);
    await st.markSignup(email, res.ok ? "sent" : "queued", res.error || "");
    if (res.ok) sent++;
  }
  return { sent, pending: pending.length - sent };
}

// POST /api/subscribe  (form post or fetch with JSON/urlencoded body)
export async function handleSubscribe(request, env, ctx) {
  const wantsJson = (request.headers.get("accept") || "").includes("application/json");
  const reply = (ok, msg, status = 200) => wantsJson
    ? new Response(JSON.stringify({ ok, message: msg }), { status, headers: { "content-type": "application/json", "cache-control": "no-store" } })
    : new Response(null, { status: 303, headers: { location: `/newsletter?${ok ? "ok=1" : `error=${encodeURIComponent(msg)}`}` } });

  let data = {};
  try {
    data = (request.headers.get("content-type") || "").includes("application/json")
      ? await request.json()
      : Object.fromEntries(await request.formData());
  } catch {}
  if (data.website) return reply(true, "ok");                       // honeypot: bots fill every field
  const email = String(data.email || "").trim().toLowerCase();
  if (!EMAIL.test(email)) return reply(false, "That doesn't look like an email address.", 400);

  const st = store(env);
  const ip = request.headers.get("cf-connecting-ip") || "";
  if (!(await st.signupAllowed(ip))) return reply(false, "Too many signups from here, try again later.", 429);
  await st.addSignup(email, request.cf?.country || "");
  ctx.waitUntil((async () => {
    const res = await forwardSignup(env, email);
    await st.markSignup(email, res.ok ? "sent" : "queued", res.error || "");
  })());
  return reply(true, "ok");
}

// ---- issues: web version + "latest issue" screenshot ------------------------------
// The weekly job posts each issue (the Audienceful draft's Tiptap JSON) to /api/newsletter/issue
// with the NEWSLETTER_TOKEN, screenshots /newsletter/issue/<id>, and uploads the image.
// /newsletter shows the newest issue whose publishAt (its send time) has passed.
const escH = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const safeUrl = (u) => (/^(https?:|mailto:|\/)/i.test(String(u || "")) ? String(u) : "#");

function inline(nodes = []) {
  return nodes.map((n) => {
    if (n.type === "hardBreak") return "<br>";
    if (n.type === "emoji") return escH(n.attrs?.name ? `:${n.attrs.name}:` : "");
    if (n.type === "mergeTag") return escH(n.attrs?.default_value || "");
    if (n.type !== "text") return "";
    let h = escH(n.text);
    for (const m of n.marks || []) {
      if (m.type === "bold") h = `<b>${h}</b>`;
      else if (m.type === "italic") h = `<i>${h}</i>`;
      else if (m.type === "underline") h = `<u>${h}</u>`;
      else if (m.type === "strike") h = `<s>${h}</s>`;
      else if (m.type === "code") h = `<code>${h}</code>`;
      else if (m.type === "link") h = `<a href="${escH(safeUrl(m.attrs?.href))}">${h}</a>`;
    }
    return h;
  }).join("");
}
const ytId = (u) => String(u || "").match(/(?:youtu\.be\/|v=|shorts\/|embed\/)([\w-]{11})/)?.[1];
function block(n) {
  const kids = (n.content || []).map(block).join("");
  switch (n.type) {
    case "heading": { const l = Math.min(4, Math.max(1, n.attrs?.level || 2)); return `<h${l}>${inline(n.content)}</h${l}>`; }
    case "paragraph": return `<p>${inline(n.content) || "&nbsp;"}</p>`;
    case "bulletList": return `<ul>${kids}</ul>`;
    case "orderedList": return `<ol>${kids}</ol>`;
    case "listItem": return `<li>${kids}</li>`;
    case "blockquote": return `<blockquote>${kids}</blockquote>`;
    case "codeBlock": return `<pre>${escH((n.content || []).map((t) => t.text || "").join(""))}</pre>`;
    case "horizontalRule": return "<hr>";
    case "image": {
      const img = `<img src="${escH(safeUrl(n.attrs?.src))}" alt="${escH(n.attrs?.alt)}">`;
      return n.attrs?.link ? `<a href="${escH(safeUrl(n.attrs.link))}">${img}</a>` : img;
    }
    case "captionedImage": return `<figure>${kids}</figure>`;
    case "figcaption": return `<figcaption>${inline(n.content)}</figcaption>`;
    case "button2": return `<p><a class="btn" href="${escH(safeUrl(n.attrs?.url))}">${inline(n.content)}</a></p>`;
    case "video": {
      const id = ytId(n.attrs?.src);
      return id ? `<a class="vid" href="${escH(safeUrl(n.attrs.src))}"><img src="https://i.ytimg.com/vi/${id}/hqdefault.jpg" alt="video"><span>▶</span></a>` : "";
    }
    case "container": return `<div class="box">${kids}</div>`;
    case "columns": return `<div class="cols">${kids}</div>`;
    case "column": return `<div>${kids}</div>`;
    default: return kids;
  }
}

export function renderIssue(issue) {
  const body = (issue.doc?.content || []).map(block).join("");
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escH(issue.subject)} | Supernihil newsletter</title><meta name="robots" content="noindex">
<link rel="icon" href="/static/favicon.svg">
<style>
body{margin:0;background:#d3d3d3;font:16px/25px Inter,-apple-system,"Segoe UI",Helvetica,Arial,sans-serif;color:#000}
.top{max-width:600px;margin:0 auto;padding:18px 16px 10px;font-size:12px;letter-spacing:1px;text-transform:uppercase}
.top a{color:#000}
.canvas{max-width:600px;margin:0 auto 40px;background:#fff;padding:30px 40px;box-sizing:border-box}
h1{font-size:36px;line-height:40px;font-weight:900;letter-spacing:-1.2px;margin:0 0 12px}
h2{font-size:24px;line-height:30px;font-weight:800;letter-spacing:-.5px;margin:22px 0 8px}
h3{font-size:19px;line-height:25px;font-weight:800;margin:14px 0 6px}
p{margin:8px 0} a{color:#ff0000} img{max-width:100%;display:block;margin:16px 0}
pre{background:#f1f1f1;padding:12px 14px;font:13px/19px ui-monospace,Menlo,monospace;white-space:pre-wrap;margin:14px 0}
code{font-family:ui-monospace,Menlo,monospace;background:#f1f1f1;padding:0 3px}
ul,ol{padding-left:22px} li{margin:4px 0} li p{margin:0}
.btn{display:inline-block;background:#000;color:#ff0000;font-weight:800;letter-spacing:.5px;padding:10px 15px;text-decoration:none;margin:12px 0}
.vid{position:relative;display:block}.vid span{position:absolute;inset:0;display:grid;place-items:center;font-size:48px;color:#fff;text-shadow:0 2px 8px #000}
.box{background:#d3d3d3;padding:20px;margin:18px 0}.cols{display:flex;gap:20px}.cols>div{flex:1}
blockquote{border-left:4px solid #ff0000;margin:12px 0;padding-left:14px}
@media(max-width:560px){.canvas{padding:20px 18px}h1{font-size:30px;line-height:34px}}
</style></head><body>
<div class="top"><a href="/newsletter">supernihil newsletter</a> · ${escH(issue.publishAt.slice(0, 10))}</div>
<div class="canvas">${body}</div>
</body></html>`;
}

const authed = (request, env) => !!env.NEWSLETTER_TOKEN && request.headers.get("authorization") === `Bearer ${env.NEWSLETTER_TOKEN}`;
const jsonRes = (d, status = 200) => new Response(JSON.stringify(d), { status, headers: { "content-type": "application/json", "cache-control": "no-store" } });

// PUT  /api/newsletter/issue               {id, subject, preheader, publishAt, label?, doc}
// PUT  /api/newsletter/issue/<id>/image    raw jpeg/png/webp body
export async function handleIssueApi(request, env, path) {
  if (!authed(request, env)) return jsonRes({ error: "unauthorized" }, 401);
  const st = store(env);
  if (path === "/api/newsletter/issue" && request.method === "PUT") {
    const b = await request.json();
    const id = String(b.id || "").toLowerCase().replace(/[^a-z0-9-]/g, "");
    if (!id || !b.subject || !b.doc?.content || !/^\d{4}-\d{2}-\d{2}T/.test(b.publishAt || "")) return jsonRes({ error: "need id, subject, publishAt (ISO), doc" }, 400);
    const issue = await st.saveIssue({ id, subject: String(b.subject).slice(0, 200), preheader: String(b.preheader || "").slice(0, 255), publishAt: new Date(b.publishAt).toISOString(), label: b.label === "sample issue" ? "sample issue" : "latest issue", doc: b.doc, image: null });
    return jsonRes({ ok: true, id: issue.id, url: `/newsletter/issue/${issue.id}` });
  }
  const m = path.match(/^\/api\/newsletter\/issue\/([a-z0-9-]+)\/image$/);
  if (m && request.method === "PUT") {
    const ct = request.headers.get("content-type") || "image/jpeg";
    const ext = ct.includes("png") ? "png" : ct.includes("webp") ? "webp" : "jpg";
    const key = `assets/newsletter/${m[1]}.${ext}`;
    await env.MEDIA.put(key, request.body, { httpMetadata: { contentType: ct } });
    const it = await st.setIssueImage(m[1], `/${key}?v=${Date.now()}`);
    if (!it) return jsonRes({ error: "unknown issue" }, 404);
    await caches.default.delete(new Request(`https://supernihil.party/${key}`)).catch(() => {});
    return jsonRes({ ok: true, image: it.image });
  }
  return jsonRes({ error: "not found" }, 404);
}

// GET /newsletter/issue/<id>: published issues are public; unpublished ones need the token
export async function serveIssue(request, env, id) {
  const it = (await store(env).issues()).find((x) => x.id === id);
  if (!it || (it.publishAt > new Date().toISOString() && !authed(request, env))) return null;
  return new Response(renderIssue(it), { headers: { "content-type": "text/html; charset=utf-8", "cache-control": "public, max-age=300" } });
}
