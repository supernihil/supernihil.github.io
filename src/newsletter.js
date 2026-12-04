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
    body: JSON.stringify({ email, tags: ["website signup"] }),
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
