// /api/digest?since=YYYY-MM-DD — what happened in the supernihil universe since a date:
// new works on supernihil.party, new videos on youtube.com/@supernihil and new products on
// spitebites.party. Only those three make `anything` true (= worth an issue). GitHub activity on
// github.com/sloev is included as background context only and never triggers an issue.
import { getContent, store } from "./content.js";

const YT_CHANNEL = "UCnDoSq5OQ6vbluEq4Ujn60g";
const GH_USER = "sloev";
const ORIGIN = "https://supernihil.party";
const unxml = (s) => String(s || "").replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'");

async function youtube(since) {
  const r = await fetch(`https://www.youtube.com/feeds/videos.xml?channel_id=${YT_CHANNEL}`, { cf: { cacheTtl: 900 } });
  if (!r.ok) throw new Error(`youtube ${r.status}`);
  const xml = await r.text();
  return [...xml.matchAll(/<entry>([\s\S]*?)<\/entry>/g)].map(([, e]) => ({
    title: unxml(e.match(/<title>([\s\S]*?)<\/title>/)?.[1]),
    url: `https://www.youtube.com/watch?v=${e.match(/<yt:videoId>(.*?)<\/yt:videoId>/)?.[1]}`,
    published: e.match(/<published>(.*?)<\/published>/)?.[1],
    thumbnail: e.match(/<media:thumbnail url="([^"]+)"/)?.[1],
    description: unxml(e.match(/<media:description>([\s\S]*?)<\/media:description>/)?.[1]).slice(0, 400),
  })).filter((v) => v.published >= since);
}

// spitebites.party/feed.xml is a Google Merchant feed (one item per size variant, no dates).
export async function spitebites(env) {
  const r = await fetch("https://spitebites.party/feed.xml", { cf: { cacheTtl: 900 } });
  if (!r.ok) throw new Error(`spitebites ${r.status}`);
  const xml = await r.text();
  const byId = new Map();
  for (const [, it] of xml.matchAll(/<item>([\s\S]*?)<\/item>/g)) {
    const tag = (t) => unxml(it.match(new RegExp(`<g:${t}>([\\s\\S]*?)</g:${t}>`))?.[1] || "");
    const id = tag("item_group_id") || tag("id");
    if (!id || byId.has(id)) continue;
    byId.set(id, {
      id, title: tag("title").replace(/^Spite Bites\s+/, "").replace(/\s+–\s+\w+$/, ""),
      description: tag("description").slice(0, 400), price: tag("price"),
      url: tag("link").replace(/\?ref=feed$/, ""), image: tag("image_link"),
    });
  }
  const seen = await store(env).productsSeen([...byId.keys()]);
  return [...byId.values()].map((p) => ({ ...p, firstSeen: seen[p.id] === "0000" ? null : seen[p.id] }));
}

async function github(env, since) {
  const headers = { "user-agent": "supernihil-digest", accept: "application/vnd.github+json", ...(env.GITHUB_TOKEN ? { authorization: `Bearer ${env.GITHUB_TOKEN}` } : {}) };
  const get = async (p) => {
    const r = await fetch(`https://api.github.com${p}`, { headers, cf: { cacheTtl: 900 } });
    if (!r.ok) throw new Error(`github ${r.status} ${p}`);
    return r.json();
  };
  const [events, repos] = await Promise.all([
    get(`/users/${GH_USER}/events/public?per_page=100`),
    get(`/users/${GH_USER}/repos?sort=created&direction=desc&per_page=30`),
  ]);
  const recent = events.filter((e) => e.created_at >= since);
  const newRepos = repos.filter((r) => !r.fork && r.created_at >= since)
    .map((r) => ({ name: r.full_name, url: r.html_url, description: r.description, homepage: r.homepage || null, language: r.language, created: r.created_at }));
  const releases = recent.filter((e) => e.type === "ReleaseEvent" && e.payload?.action === "published")
    .map((e) => ({ repo: e.repo.name, name: e.payload.release?.name || e.payload.release?.tag_name, url: e.payload.release?.html_url, at: e.created_at }));
  const pushes = {};
  for (const e of recent.filter((e) => e.type === "PushEvent")) {
    const p = (pushes[e.repo.name] ||= { repo: e.repo.name, url: `https://github.com/${e.repo.name}`, pushes: 0, commits: 0, messages: [], last: e.created_at });
    p.pushes += 1;
    p.commits += e.payload?.size || e.payload?.commits?.length || 0;     // GitHub often omits these now
    for (const c of e.payload?.commits || []) if (p.messages.length < 8) p.messages.push(c.message.split("\n")[0].slice(0, 120));
  }
  const pushList = Object.values(pushes).sort((a, b) => b.pushes - a.pushes);
  // a short README excerpt for new repos and the busiest ones, so the newsletter can say what they are
  const readme = async (full) => {
    try {
      const r = await fetch(`https://api.github.com/repos/${full}/readme`, { headers: { ...headers, accept: "application/vnd.github.raw" }, cf: { cacheTtl: 3600 } });
      if (!r.ok) return null;
      return (await r.text()).replace(/<[^>]+>/g, " ").replace(/!\[[^\]]*\]\([^)]*\)/g, "").replace(/\s+/g, " ").trim().slice(0, 600);
    } catch { return null; }
  };
  const want = [...new Set([...newRepos.map((r) => r.name), ...pushList.slice(0, 5).map((p) => p.repo)])].slice(0, 8);
  const excerpts = Object.fromEntries(await Promise.all(want.map(async (n) => [n, await readme(n)])));
  for (const r of newRepos) r.readme = excerpts[r.name] ?? null;
  for (const p of pushList) if (p.repo in excerpts) p.readme = excerpts[p.repo];
  return { newRepos, releases, pushes: pushList };
}

export async function handleDigest(request, env, ctx) {
  const url = new URL(request.url);
  const since = /^\d{4}-\d{2}-\d{2}$/.test(url.searchParams.get("since") || "")
    ? url.searchParams.get("since") : new Date(Date.now() - 7 * 864e5).toISOString().slice(0, 10);
  const cacheKey = new Request(`${ORIGIN}/api/digest?since=${since}`);
  const hit = await caches.default.match(cacheKey);
  if (hit) return hit;

  const content = await getContent(env);
  const works = content.works.filter((w) => w.date >= since).map((w) => ({
    title: w.title, date: w.date, category: w.category, type: w.type, summary: w.summary,
    url: `${ORIGIN}/works/${encodeURIComponent(w.slug)}`, image: w.cover ? `${ORIGIN}/assets/og/${w.slug}.jpg` : null,
    links: w.links,
  }));
  const settle = async (p) => { try { return await p; } catch (e) { return { error: e.message }; } };
  const [yt, gh, sb] = await Promise.all([settle(youtube(since)), settle(github(env, since)), settle(spitebites(env))]);
  const products = Array.isArray(sb) ? sb.filter((p) => p.firstSeen && p.firstSeen >= since) : [];
  const body = {
    since, generated: new Date().toISOString(),
    site: { works },
    youtube: Array.isArray(yt) ? { videos: yt } : yt,
    spitebites: Array.isArray(sb) ? { newProducts: products } : sb,
    github_context_only: gh,
  };
  body.anything = works.length > 0 || (Array.isArray(yt) && yt.length > 0) || products.length > 0;
  const res = new Response(JSON.stringify(body, null, 2), { headers: { "content-type": "application/json; charset=utf-8", "cache-control": "public, max-age=1800" } });
  ctx.waitUntil(caches.default.put(cacheKey, res.clone()));
  return res;
}
