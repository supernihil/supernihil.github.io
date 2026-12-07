// HTML templates (markup and class names follow the original Jekyll design).
import { V } from "./statics.js";
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const enc = (slug) => encodeURIComponent(slug);
const label = (c, k) => c.t?.[k] ?? k;
const year = (w) => w.date.slice(0, 4);
const ORIGIN = "https://supernihil.party";
const DESC = "Supernihil is an archive of experimental audiovisual works, interactive installations and digital artifacts. Based in Svendborg, Denmark.";

function youtubeId(u) {
  const m = String(u || "").match(/(?:youtu\.be\/|v=|shorts\/|embed\/)([\w-]{11})/);
  return m ? m[1] : null;
}

const DEFAULT_OG = "/assets/og/supernihil.jpg";
// links to other sites open in a new tab; anything on supernihil.party stays in this one
const isExternal = (u) => /^https?:\/\//i.test(u || "") && !/^https?:\/\/(www\.)?supernihil\.party(\/|$)/i.test(u);
const PERSON = { "@type": "Person", name: "supernihil", url: ORIGIN, sameAs: ["https://github.com/sloev"] };
const SUBTITLES = [
  "laboratory of intense speculation and multidisciplinary R&D into the weird",
];

// Every work gets a still JPG for link previews (GIFs are too big or not shown by most platforms).
export const ogImage = (w) => (w?.cover ? `/assets/og/${w.slug}.jpg` : DEFAULT_OG);
// Small still (≈480px JPG) shown first everywhere; the animated GIF only plays while on screen.
const poster = (w) => w?.poster || w?.thumbnail;
const isGif = (u) => /\.gif$/i.test(u || "");
function stillImg(w, { cls = "", alt = "", eager = false, ar = true } = {}) {
  const src = poster(w);
  if (!src) return "";
  const anim = w.anim ? ` data-anim="${esc(w.anim)}"` : "";
  return `<img src="${esc(src)}"${anim} alt="${esc(alt)}" ${eager ? 'fetchpriority="high"' : 'loading="lazy"'} decoding="async"${ar ? ` width="480" height="${Math.round(480 / (w.ar || 1))}" style="aspect-ratio:${w.ar}"` : ""}${cls ? ` class="${cls}"` : ""}>`;
}

function layout({ title, desc, image, imageAlt, path, body, nav, bodyClass = "", type = "website", jsonld = null, subtitle = false, ghost = false }) {
  const item = (key, text, href) => `<li><a href="${href}"${nav === key ? ' class="active"' : ""}>${text}</a></li>`;
  const fullTitle = title ? `${title} | Supernihil` : "Supernihil — archive of audiovisual works, code and live performances";
  const d = desc || DESC;
  const url = `${ORIGIN}${path}`;
  const img = `${ORIGIN}${image || DEFAULT_OG}`;
  const ld = [{ "@context": "https://schema.org", "@type": "WebSite", name: "Supernihil", url: ORIGIN, description: DESC, author: PERSON }, ...(jsonld ? [jsonld] : [])];
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(fullTitle)}</title>
<meta name="description" content="${esc(d)}">
<meta name="author" content="supernihil">
<meta name="theme-color" content="#ff0000">
<base target="_self">
<link rel="canonical" href="${esc(url)}">
<link rel="alternate" type="application/rss+xml" href="/feed.xml" title="Supernihil">
<meta property="og:site_name" content="Supernihil">
<meta property="og:type" content="${type}">
<meta property="og:url" content="${esc(url)}">
<meta property="og:title" content="${esc(title || "Supernihil")}">
<meta property="og:description" content="${esc(d)}">
<meta property="og:image" content="${esc(img)}">
<meta property="og:image:alt" content="${esc(imageAlt || title || "Supernihil")}">
<meta property="og:locale" content="en_GB">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:title" content="${esc(title || "Supernihil")}">
<meta name="twitter:description" content="${esc(d)}">
<meta name="twitter:image" content="${esc(img)}">
<script type="application/ld+json">${JSON.stringify(ld.length === 1 ? ld[0] : ld).replace(/</g, "\\u003c")}</script>
<link rel="icon" href="/static/favicon.svg" type="image/svg+xml">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preload" as="style" href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;700;800;900&display=swap" onload="this.onload=null;this.rel='stylesheet'">
<noscript><link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;700;800;900&display=swap"></noscript>
<link rel="stylesheet" href="/static/style.css?v=${V}">
</head>
<body${bodyClass ? ` class="${bodyClass}"` : ""}>
<header>
  <div class="header-content">
    ${subtitle ? `<h1 class="site-title"><a href="/">Supernihil</a></h1>` : `<p class="site-title"><a href="/">Supernihil</a></p>`}
    <p class="site-sub" data-ghost-goals="${esc(JSON.stringify(SUBTITLES))}">${esc(SUBTITLES[0])}</p>
    <nav>
      <ul class="nav-links">
        ${item("works", "works", "/")}
        ${item("walk", "walk", "/walk")}
        ${item("tools", "tools", "/tools")}
        ${item("zines", "zines", "/zines")}
        ${item("info", "info", "/info")}
        ${item("newsletter", '<span class="nav-long">newsletter</span><span class="nav-short">news</span>', "/newsletter")}
      </ul>
    </nav>
  </div>
</header>
<main>
${body}
</main>
<script type="module" src="/static/site.js?v=${V}"></script>
<script type="module" src="/static/ghost.js?v=${V}"></script>
</body>
</html>`;
}

// small, stable tilt per card (-1.2..1.2deg), derived from the slug
function tilt(slug) {
  let h = 0;
  for (const ch of slug) h = (h * 31 + ch.charCodeAt(0)) | 0;
  return ((((h % 25) + 25) % 25) - 12) / 10;
}

// the little black/red label on a card: LIVE, TOOL or ZINE
const stickers = (w) => [w.type === "live" && "LIVE", w.tool && "TOOL", w.zine && "ZINE"].filter(Boolean)
  .map((t, i) => `<span class="sticker"${i ? ` style="top:${-8 + i * 22}px"` : ""}>${t}</span>`).join("");

function workCards(works) {
  return works.map((w, i) => `
  <div class="work-item" style="--tilt:${tilt(w.slug)}deg">${stickers(w)}
    <a href="/works/${enc(w.slug)}">
      ${stillImg(w, { cls: "grid-thumb", alt: w.title, eager: i < 4 })}
      <div class="work-info">
        <span class="work-title">${esc(w.title)}</span>
        <span class="work-date">${year(w)}</span>
      </div>
    </a>
  </div>`).join("");
}

export function renderZines(c) {
  const zines = c.works.filter((w) => w.zine);
  return layout({
    title: "Zines",
    desc: "Zines from supernihil.",
    path: "/zines",
    nav: "zines",
    body: `<div class="tools-head"><h1 class="work-name"><span>Zines</span></h1>
  <p class="nl-lede">Printed matter from the lab. Each one is also a work in the archive.</p></div>
<div class="works-grid">${zines.length ? workCards(zines) : "<p>No zines yet. The photocopier is warming up.</p>"}</div>`,
  });
}

export function renderIndex(c) {
  const cards = workCards(c.works);
  return layout({
    path: "/",
    nav: "works",
    subtitle: true,
    imageAlt: "Supernihil: archive of audiovisual works",
    jsonld: {
      "@context": "https://schema.org", "@type": "CollectionPage", name: "Supernihil — works", url: ORIGIN + "/",
      mainEntity: { "@type": "ItemList", numberOfItems: c.works.length, itemListElement: c.works.slice(0, 30).map((w, i) => ({ "@type": "ListItem", position: i + 1, url: `${ORIGIN}/works/${enc(w.slug)}`, name: w.title })) },
    },
    body: `<div class="works-grid">${cards || "<p>No works yet.</p>"}\n</div>`,
  });
}

export function renderWork(c, i) {
  const w = c.works[i];
  const newer = c.works[i - 1];
  const older = c.works[i + 1];
  const yt = youtubeId(w.video_url);
  const vimeo = !yt && String(w.video_url || "").match(/vimeo\.com\/(\d+)/)?.[1];
  const embed = yt ? `https://www.youtube-nocookie.com/embed/${yt}` : vimeo ? `https://player.vimeo.com/video/${vimeo}` : "";
  const shorts = /shorts\//.test(w.video_url || "");

  const media = embed
    ? `<div class="work-video${shorts ? " portrait" : ""}"><iframe src="${esc(embed)}" title="${esc(w.title)}" loading="lazy" allow="autoplay; fullscreen; picture-in-picture" allowfullscreen></iframe></div>`
    : w.cover ? (isGif(w.cover)
      ? `<img src="${esc(ogImage(w))}" data-full="${esc(w.full || w.cover)}" alt="${esc(w.title)}" fetchpriority="high" style="aspect-ratio:${w.ar}">`
      : `<img src="${esc(w.cover)}" alt="${esc(w.title)}" fetchpriority="high" style="aspect-ratio:${w.ar}">`) : "";
  const step = (x, dir) => x ? `<a class="work-step ${dir}" href="/works/${enc(x.slug)}">
      ${poster(x) ? stillImg(x, { ar: false }) : "<span class=\"noimg\"></span>"}
      <span class="work-step-label">${dir === "newer" ? "← newer" : "older →"}</span>
      <span class="work-step-title">${esc(x.title)}</span>
    </a>` : "<span></span>";

  return layout({
    title: `${w.title} (${year(w)})`,
    desc: w.summary || `${w.title}: ${label(c, w.category)}, ${year(w)}.`,
    image: ogImage(w),
    imageAlt: w.title,
    type: "article",
    path: `/works/${enc(w.slug)}`,
    nav: "works",
    jsonld: {
      "@context": "https://schema.org",
      "@type": w.type === "live" ? "Event" : w.category === "video" ? "VideoObject" : w.category === "code" ? "SoftwareSourceCode" : "CreativeWork",
      name: w.title, url: `${ORIGIN}/works/${enc(w.slug)}`, description: w.summary,
      ...(w.type === "live" ? { startDate: w.date, eventStatus: "https://schema.org/EventScheduled", performer: PERSON } : { dateCreated: w.date, creator: PERSON }),
      ...(w.category === "video" && w.type !== "live" ? { uploadDate: w.date, thumbnailUrl: `${ORIGIN}${ogImage(w)}`, ...(w.video_url ? { contentUrl: w.video_url } : {}) } : {}),
      image: `${ORIGIN}${ogImage(w)}`, genre: label(c, w.category),
      ...(w.links.length ? { sameAs: w.links.map((l) => l.url) } : {}),
    },
    body: `<article class="work${embed ? " has-video" : ""}">
  <div class="work-stage">
    <figure class="work-media">${media}</figure>
    <div class="work-side">
      <div class="work-head">
        <span class="work-year" aria-hidden="true">${year(w)}</span>
        <h1 class="work-name"><span>${esc(w.title)}</span></h1>
      </div>
      <p class="work-tags"><time datetime="${w.date}">${esc(new Date(w.date).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" }))}</time><span class="chip">${esc(label(c, w.category))}</span><span class="chip">${esc(label(c, w.type))}</span></p>
      ${w.summary ? `<p class="work-summary">${esc(w.summary)}</p>` : ""}
      <div class="work-body">${w.body}</div>
      ${w.links.length ? `<ul class="prominent-links">${w.links.map((l) => `<li><a href="${esc(l.url)}"${isExternal(l.url) ? ' target="_blank" rel="noopener"' : ""} class="prominent-link">${esc(label(c, l.label))} →</a></li>`).join("")}</ul>` : ""}
    </div>
  </div>
  <nav class="work-steps">${step(newer, "newer")}${step(older, "older")}</nav>
</article>`,
  });
}

export function renderInfo(c) {
  const works = c.works;
  const years = works.map((w) => Number(year(w)));
  const min = Math.min(...years), max = Math.max(...years);
  const byYear = new Map();
  for (const w of [...works].reverse()) (byYear.get(Number(year(w))) || byYear.set(Number(year(w)), []).get(Number(year(w)))).push(w);
  const cols = [];
  for (let y = min; y <= max; y++) {
    const list = byYear.get(y) || [];
    cols.push(`<div class="punch-col"><div class="punch-stack">${list.map((w) => `<a class="punch ${w.type}" href="/works/${enc(w.slug)}" title="${esc(w.title)} (${y})"></a>`).join("")}</div><span class="punch-year">${String(y).slice(2)}</span></div>`);
  }
  const live = works.filter((w) => w.type === "live").length;
  const cats = [...works.reduce((m, w) => m.set(w.category, (m.get(w.category) || 0) + 1), new Map())].sort((a, b) => b[1] - a[1]);

  return layout({
    title: "Info",
    desc: "SUPERNIHIL is L.I.S.M.I.W, the Laboratory of Intense Speculation and Multidisciplinary R&D Into the Weird: software, audio-visual works and performances about the divide between organics and machines.",
    path: "/info",
    nav: "info",
    ghost: true,
    jsonld: { "@context": "https://schema.org", "@type": "AboutPage", name: "About Supernihil", url: ORIGIN + "/info", about: PERSON },
    body: `<div class="info">
  <div class="info-text" data-ghost>${(c.pages.info || "").replace(/<h2>([\s\S]*?)<\/h2>/g, "<h2><span>$1</span></h2>").replace(/<a href="mailto:[^"]*">contact →<\/a>/i, '<a href="#contact-form">contact →</a>')}
  <section class="contact-box" id="contact-form" aria-labelledby="contact-title">
    <h2 id="contact-title"><span>Contact</span></h2>
    <form class="nl-form contact-form" method="post" action="/api/contact" autocomplete="on">
      <label class="nl-label" for="contact-name">your name</label>
      <input id="contact-name" name="name" type="text" maxlength="100" required autocomplete="name" placeholder="your name">
      <label class="nl-label" for="contact-email">your email</label>
      <input id="contact-email" name="email" type="email" maxlength="254" required autocomplete="email" placeholder="you@example.com">
      <label class="nl-label" for="contact-message">message</label>
      <textarea id="contact-message" name="message" rows="6" maxlength="5000" required placeholder="what's on your mind?"></textarea>
      <input class="nl-hp" type="text" name="website" tabindex="-1" autocomplete="off" aria-hidden="true">
      <div class="nl-row"><button class="prominent-link" type="submit">send message →</button></div>
      <p class="nl-msg" role="status" aria-live="polite"></p>
    </form>
  </section>
  <script>
  for (const f of document.querySelectorAll(".contact-form")) f.addEventListener("submit", async (e) => {
    e.preventDefault();
    const msg = f.querySelector(".nl-msg"), btn = f.querySelector("button");
    btn.disabled = true; msg.textContent = "sending…";
    try {
      const r = await fetch(f.action, { method: "POST", body: new FormData(f), headers: { accept: "application/json" } });
      const j = await r.json();
      if (j.ok) { f.reset(); f.classList.add("done"); msg.textContent = "Message sent. Thanks for getting in touch."; }
      else msg.textContent = j.message || "Couldn’t send your message. Please try again.";
    } catch { msg.textContent = "Network trouble. Please try again."; }
    btn.disabled = false;
  });
  </script>
  </div>
  <aside class="archive">
    <h2><span>The archive</span></h2>
    <div class="archive-numbers">
      <div><b>${works.length}</b><span>works</span></div>
      <div><b>${min}–${String(max).slice(2)}</b><span>years</span></div>
      <div><b class="red">${live}</b><span>live</span></div>
      <div><b>${works.length - live}</b><span>static</span></div>
    </div>
    <div class="punchcard" role="img" aria-label="Works per year, ${min} to ${max}">${cols.join("")}</div>
    <p class="punch-legend"><i class="punch live"></i> live <i class="punch static"></i> static · one square per work</p>
    <div class="archive-nl">
      <h2><span>Newsletter</span></h2>
      <p>At most once a week, only when something happened.</p>
      ${newsletterForm({ compact: true })}
    </div>
    <p class="archive-cats">${cats.map(([k, n]) => `<span class="chip">${esc(label(c, k))} ${n}</span>`).join(" ")}</p>
  </aside>
</div>
  <section class="visitor-stats" aria-labelledby="visitor-stats-title">
    <div class="vs-head"><div><h2 id="visitor-stats-title"><span>Visitor statistics</span></h2><p>Public, aggregated activity from this site. No cookies or visitor-level records are published.</p></div>
      <label class="vs-range">Period <select id="vs-days" aria-label="Statistics period"><option value="7">7 days</option><option value="30" selected>30 days</option><option value="90">90 days</option><option value="365">365 days</option></select></label>
    </div>
    <p id="vs-status" class="vs-status" role="status">Loading the numbers…</p>
    <div class="vs-metrics"><div class="vs-metric"><b id="vs-views">—</b><span>page views</span></div><div class="vs-metric"><b id="vs-visitors">—</b><span>visitor-days</span></div><div class="vs-metric"><b id="vs-pages">—</b><span>pages visited</span></div><div class="vs-metric"><b id="vs-countries">—</b><span>countries</span></div></div>
    <div class="vs-grid">
      <section class="vs-panel vs-wide"><h3>Traffic over time</h3><div id="vs-timeline" class="vs-chart"></div></section>
      <section class="vs-panel"><h3>Most visited pages</h3><div id="vs-paths" class="vs-bars"></div></section><section class="vs-panel"><h3>Where visitors come from</h3><div id="vs-refs" class="vs-bars"></div></section>
      <section class="vs-panel"><h3>Countries</h3><div id="vs-countries-list" class="vs-bars"></div></section><section class="vs-panel"><h3>Devices</h3><div id="vs-devices" class="vs-breakdown"></div></section>
      <section class="vs-panel"><h3>Browsers</h3><div id="vs-browsers" class="vs-bars"></div></section><section class="vs-panel"><h3>Operating systems</h3><div id="vs-systems" class="vs-bars"></div></section>
      <section class="vs-panel"><h3>Visit time (UTC)</h3><div id="vs-hours" class="vs-hours"></div><p class="vs-note">Darker cells mean more page views.</p></section><section class="vs-panel"><h3>Cloudflare edge locations</h3><div id="vs-colos" class="vs-bars"></div></section><section class="vs-panel"><h3>Connection protocols</h3><div id="vs-protocols" class="vs-bars"></div></section><section class="vs-panel"><h3>Languages</h3><div id="vs-languages" class="vs-bars"></div></section>
    </div>
    <p class="vs-foot" id="vs-updated"></p><p class="vs-note">Source: Supernihil’s Cloudflare Worker analytics. Page views exclude detected bots and prefetches. “Visitor-days” is a privacy-preserving daily estimate; returning on several days can count once on each day. Hourly activity is UTC. Browser, OS, hour and edge-location breakdowns begin when those fields are introduced; earlier records remain included in available historical totals.</p>
    <script type="module" src="/static/stats.js?v=${V}"></script>
  </section>`,
  });
}

export function renderWalk(c) {
  const data = c.works.map((w) => ({ slug: w.slug, title: w.title, date: w.date, type: w.type, thumb: poster(w), anim: w.anim, ar: w.ar }));
  return layout({
    title: "Walk",
    desc: "Walk through the Supernihil archive together with the other visitors, peer to peer.",
    path: "/walk",
    nav: "walk",
    bodyClass: "walk-page",
    body: `<div class="walk" id="walk">
  <div class="w-far" aria-hidden="true"><span>SUPERNIHIL</span><span>SUPERNIHIL</span><span>SUPERNIHIL</span><span>SUPERNIHIL</span><span>SUPERNIHIL</span><span>SUPERNIHIL</span></div>
  <div class="w-world"><div class="w-ground"></div></div>
  <div class="w-map" aria-hidden="true"></div>
  <button type="button" class="w-edge l" hidden><span class="w-edge-a">◀</span><span class="w-edge-n"></span><span class="w-edge-t"></span></button>
  <button type="button" class="w-edge r" hidden><span class="w-edge-t"></span><span class="w-edge-n"></span><span class="w-edge-a">▶</span></button>
  <div class="w-hud">
    <span class="chip w-count">1 here</span>
    <span class="w-state">…</span>
  </div>
  <button class="w-prompt" type="button" hidden><span class="w-key">↑</span> open <b></b></button>
  <form class="w-talk" autocomplete="off">
    <input name="input" maxlength="140" placeholder="press enter to talk" aria-label="Say something">
  </form>
  <div class="w-pad" aria-hidden="true">
    <button type="button" class="w-left" tabindex="-1">◀</button>
    <button type="button" class="w-right" tabindex="-1">▶</button>
    <button type="button" class="w-jump" tabindex="-1">▲</button>
  </div>
  <p class="w-note"><span class="w-keys">← → walk · space jump · ↑ open · enter talk. </span>Visitors connect peer to peer over <a href="/works/corvax">CORVAX</a> and can see each other's IP.</p>
</div>
<script type="application/json" id="walk-data">${JSON.stringify(data).replace(/</g, "\\u003c")}</script>
<script type="module" src="/static/walk.js?v=${V}"></script>`,
  });
}

const NEWSLETTER_BLURB = "At most once a week, and only when something actually happened in the supernihil universe: new works here, new code on github.com/sloev, new videos on youtube.com/@supernihil.";
function newsletterForm({ compact = false } = {}) {
  return `<form class="nl-form${compact ? " compact" : ""}" method="post" action="/api/subscribe">
  <label class="nl-label" for="nl-email${compact ? "-c" : ""}">your email</label>
  <div class="nl-row">
    <input id="nl-email${compact ? "-c" : ""}" type="email" name="email" required autocomplete="email" inputmode="email" placeholder="you@somewhere.net">
    <button class="prominent-link" type="submit">subscribe →</button>
  </div>
  <input class="nl-hp" type="text" name="website" tabindex="-1" autocomplete="off" aria-hidden="true">
  <p class="nl-msg" role="status"></p>
</form>
<script>
for (const f of document.querySelectorAll(".nl-form")) f.addEventListener("submit", async (e) => {
  e.preventDefault();
  const msg = f.querySelector(".nl-msg"), btn = f.querySelector("button");
  btn.disabled = true; msg.textContent = "…";
  try {
    const r = await fetch(f.action, { method: "POST", body: new FormData(f), headers: { accept: "application/json" } });
    const j = await r.json();
    if (j.ok) { f.classList.add("done"); msg.textContent = "You're in. Next issue lands when something happens."; }
    else msg.textContent = j.message || "Something went wrong.";
  } catch { msg.textContent = "Network trouble, try again."; }
  btn.disabled = false;
});
</script>`;
}

export function renderNewsletter(q, latest) {
  const ok = q?.get("ok"), err = q?.get("error");
  const d = latest ? new Date(latest.publishAt).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" }) : "";
  const preview = latest?.image ? `<figure class="nl-latest">
    <figcaption><span class="chip">${esc(latest.label || "latest issue")}</span> ${esc(latest.subject)} <i>· ${esc(d)}</i></figcaption>
    <a href="/newsletter/issue/${enc(latest.id)}" class="nl-shot"><img src="${esc(latest.image)}" alt="Screenshot of the ${esc(latest.label || "latest issue")}: ${esc(latest.subject)}" loading="lazy"></a>
    <a class="nl-read" href="/newsletter/issue/${enc(latest.id)}">read it on the web →</a>
  </figure>` : "";
  return layout({
    title: "Newsletter",
    desc: "The supernihil newsletter: at most once a week, only when something new happened. Works, code and videos.",
    path: "/newsletter",
    nav: "newsletter",
    body: `<div class="nl-page">
  <h1 class="work-name"><span>Newsletter</span></h1>
  <p class="nl-lede">${esc(NEWSLETTER_BLURB)}</p>
  <div class="nl-card">${ok ? `<p class="nl-done">You're in. Next issue lands when something happens.</p>` : newsletterForm()}
  ${err ? `<p class="nl-msg">${esc(err)}</p>` : ""}</div>
  <p class="nl-small">No spam, no tracking pixels beyond what the mail service needs. Every email has a one-click unsubscribe link.</p>
  ${preview}
</div>`,
  });
}

// ---- tools ---------------------------------------------------------------------
// A tool is a work with `tool: <id>` in its front matter; its page lives at /tools/<id>.
// Tools that are whole separate apps (own layout, PWA), served by the worker from R2.
const APP_TOOLS = new Set(["chapbook", "flikflak"]);
const TOOL_UI = {
  tape: `<div class="tool-card">
  <div class="tp-drop" id="tp-drop" role="button" tabindex="0" aria-label="Choose audio files">
    <b>drop audio here</b>
    <span>or tap to choose · mp3 wav flac m4a ogg aiff · folders too</span>
    <input type="file" id="tp-files" multiple accept="audio/*,.mp3,.wav,.flac,.m4a,.ogg,.aiff,.aif,.aac" hidden>
  </div>
  <div class="tp-opts">
    <label class="tp-opt"><input type="checkbox" id="tp-insert" checked><span>tape insert</span><i>spins up from a slow start</i></label>
    <label class="tp-opt"><input type="checkbox" id="tp-slow" checked><span>slowed + reverb</span><i>75% speed, a little room</i></label>
  </div>
  <div class="tp-list" id="tp-list" hidden></div>
  <div class="tp-actions">
    <button class="prominent-link" id="tp-process" type="button" disabled>process all →</button>
    <button class="tp-ghost" id="tp-zip" type="button" disabled>download zip</button>
    <button class="tp-link" id="tp-clear" type="button" disabled>clear</button>
  </div>
  <p class="tool-note">Runs entirely in your browser. Nothing is uploaded. Output is 16-bit WAV. Long files take a while.</p>
</div>
<script src="/static/tape.js?v=${V}" defer></script>`,

  share: `<div class="tool-card">
  <div class="sh-step" id="sh-pick">
    <div class="tp-drop" id="sh-drop" role="button" tabindex="0" aria-label="Choose files to share">
      <b>drop files here</b>
      <span>or tap to choose · any type, any size</span>
      <input type="file" id="sh-files" multiple hidden>
    </div>
    <ul class="sh-files" id="sh-chosen"></ul>
    <div class="tp-actions"><button class="prominent-link" id="sh-go" type="button" disabled>make link →</button></div>
    <p class="tool-err" id="sh-err"></p>
  </div>
  <div class="sh-step" id="sh-live" hidden>
    <label class="nl-label" for="sh-link">send this link</label>
    <div class="nl-row"><input id="sh-link" readonly><button class="prominent-link" id="sh-copy" type="button">copy link</button></div>
    <p class="sh-state"><i class="sh-dot"></i><span id="sh-state"></span></p>
    <ul class="sh-files sh-recv" id="sh-receivers"></ul>
  </div>
  <div class="sh-step" id="sh-get" hidden>
    <p class="sh-state"><i class="sh-dot"></i><span id="sh-rstate"></span></p>
    <div class="tp-bar sh-bigbar"><div id="sh-rbar" style="width:0%"></div></div>
    <ul class="sh-files" id="sh-incoming"></ul>
    <div class="tp-actions"><button class="prominent-link" id="sh-dl" type="button" hidden>receive files →</button></div>
  </div>
  <p class="tool-note">Files go straight from the sender's browser to yours over an encrypted peer-to-peer connection (<a href="/works/corvax">CORVAX</a>), relayed only when a direct line can't be made. Nothing is uploaded or stored, and big files are written straight to disk; the sender's tab must stay open, and a dropped line picks up where it stopped. A direct connection shows each side the other's IP address.</p>
</div>
<script type="module" src="/static/share.js?v=${V}"></script>`,

  secret: `<div class="tool-card">
  <div class="sc-step" id="sc-make" hidden>
    <label class="nl-label" for="sc-msg">the message <span class="sc-count" id="sc-count"></span></label>
    <textarea id="sc-msg" rows="7" placeholder="what nobody else should read"></textarea>
    <label class="nl-label" for="sc-pw">password</label>
    <div class="nl-row">
      <input id="sc-pw" type="password" autocomplete="new-password" spellcheck="false" placeholder="long and unguessable">
      <button class="tp-ghost" id="sc-showpw" type="button">show</button>
      <button class="tp-ghost" id="sc-gen" type="button">generate</button>
    </div>
    <p class="sc-meter" id="sc-meter"></p>
    <div class="tp-actions"><button class="prominent-link" id="sc-seal" type="button">seal message →</button></div>
    <p class="tool-err" id="sc-err"></p>
  </div>
  <div class="sc-step" id="sc-done" hidden>
    <label class="nl-label" for="sc-link">sealed. send this link</label>
    <div class="nl-row"><input id="sc-link" readonly><button class="prominent-link" id="sc-copy" type="button">copy link</button></div>
    <p class="sc-warn">Send the password a different way than the link (another app, out loud). Anyone with both can read it, forever: there is no server copy to delete.</p>
    <button class="tp-link" id="sc-again" type="button">seal another</button>
  </div>
  <div class="sc-step" id="sc-open" hidden>
    <p class="sc-sealed">a sealed message is waiting for you.</p>
    <form id="sc-unlock" autocomplete="off">
      <label class="nl-label" for="sc-opw">password</label>
      <div class="nl-row">
        <input id="sc-opw" type="password" autocomplete="off" spellcheck="false" required>
        <button class="prominent-link" type="submit">open →</button>
      </div>
      <p class="tool-err" id="sc-oerr"></p>
    </form>
  </div>
  <div class="sc-step" id="sc-read" hidden>
    <label class="nl-label">the message</label>
    <div class="sc-out" id="sc-out"></div>
    <button class="tp-link" id="sc-forget" type="button">close and forget</button>
  </div>
  <p class="tool-note">Encrypted in your browser with AES-256-GCM, key derived from the password with PBKDF2-SHA256 (600,000 rounds). The sealed message lives only in the part of the link after #, which browsers never send to any server; supernihil.party never sees the message, the password or the ciphertext. A strong password is what keeps it safe.</p>
</div>
<script src="/static/secret.js?v=${V}" defer></script>`,
};

export function renderTools(c) {
  const tools = c.works.filter((w) => w.tool && (TOOL_UI[w.tool] || APP_TOOLS.has(w.tool)));
  const cards = tools.map((w) => `
  <div class="work-item tool-item" style="--tilt:${tilt(w.slug)}deg">
    <a href="/tools/${enc(w.tool)}${APP_TOOLS.has(w.tool) ? "/" : ""}">
      ${stillImg(w, { cls: "grid-thumb", alt: w.title })}
      <div class="work-info">
        <span class="work-title">${esc(w.title)}</span>
        <span class="work-date">/tools/${esc(w.tool)}</span>
      </div>
    </a>
  </div>`).join("");
  return layout({
    title: "Tools",
    desc: "Small web tools from supernihil. They run in your browser.",
    path: "/tools",
    nav: "tools",
    body: `<div class="tools-head"><h1 class="work-name"><span>Tools</span></h1>
  <p class="nl-lede">Small instruments that run in your browser. Each one is also a work in the archive.</p></div>
<div class="works-grid">${cards || "<p>No tools yet.</p>"}</div>`,
  });
}

export function renderTool(c, id) {
  const w = c.works.find((x) => x.tool === id);
  if (!w || !TOOL_UI[id]) return null;
  return layout({
    title: `${w.title} — tool`,
    desc: w.summary,
    image: ogImage(w),
    imageAlt: w.title,
    path: `/tools/${enc(id)}`,
    nav: "tools",
    body: `<div class="tool-page">
  <h1 class="work-name"><span>${esc(w.title)}</span></h1>
  <p class="nl-lede">${esc(w.summary)}</p>
  ${TOOL_UI[id]}
  <p class="tool-about"><a href="/works/${enc(w.slug)}">about this tool →</a></p>
</div>`,
  });
}

export function renderNotFound() {
  return layout({ title: "404", path: "/", body: `<div class="info-content"><div class="about-section"><h2>404</h2><p>Page not found. <a href="/">→ works</a></p></div></div>` });
}

export function renderFeed(c) {
  const items = c.works.slice(0, 30).map((w) => `<item><title>${esc(w.title)}</title><link>${ORIGIN}/works/${enc(w.slug)}</link><guid>${ORIGIN}/works/${enc(w.slug)}</guid><pubDate>${new Date(w.date).toUTCString()}</pubDate><description>${esc(w.summary)}</description></item>`).join("");
  return `<?xml version="1.0" encoding="utf-8"?><rss version="2.0"><channel><title>Supernihil</title><link>${ORIGIN}/</link><description>An archive of works by supernihil.</description>${items}</channel></rss>`;
}

export function renderSitemap(c) {
  const newest = c.works[0]?.date;
  const urls = [["/", newest], ["/info", newest], ["/walk", newest], ["/tools", newest], ["/zines", newest], ...c.works.map((w) => [`/works/${enc(w.slug)}`, w.date])];
  return `<?xml version="1.0" encoding="utf-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${urls.map(([u, d]) => `<url><loc>${ORIGIN}${u}</loc>${d ? `<lastmod>${d}</lastmod>` : ""}</url>`).join("")}</urlset>`;
}
