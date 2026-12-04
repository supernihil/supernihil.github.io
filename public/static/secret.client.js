// SECRET — seal a message with a password; the sealed message lives only in the link's #fragment,
// which browsers never send to a server. Nothing is stored anywhere.
//
// Format (v1):  #s1.<salt>.<iv>.<ciphertext>   (base64url)
//   key   = PBKDF2-SHA256(password, salt[16], 600 000 iterations) -> AES-256-GCM
//   iv    = 12 random bytes
//   aad   = "supernihil/secret/v1"
//   plain = u32 length || utf-8 message || random padding up to a multiple of 256 bytes
(() => {
  const ITER = 600000, PAD = 256, AAD = new TextEncoder().encode("supernihil/secret/v1");
  const MAX_CHARS = 20000;
  const $ = (id) => document.getElementById(id);
  const enc = new TextEncoder(), dec = new TextDecoder();

  const b64u = (u8) => btoa(String.fromCharCode(...u8)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  const unb64u = (s) => {
    const b = atob(s.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((s.length + 3) % 4));
    return Uint8Array.from(b, (c) => c.charCodeAt(0));
  };

  async function key(password, salt, usage) {
    const base = await crypto.subtle.importKey("raw", enc.encode(password.normalize("NFC")), "PBKDF2", false, ["deriveKey"]);
    return crypto.subtle.deriveKey({ name: "PBKDF2", salt, iterations: ITER, hash: "SHA-256" }, base, { name: "AES-GCM", length: 256 }, false, [usage]);
  }

  async function seal(message, password) {
    const body = enc.encode(message);
    const total = Math.ceil((body.length + 4) / PAD) * PAD;
    const plain = new Uint8Array(total);
    crypto.getRandomValues(plain);                                   // random padding
    new DataView(plain.buffer).setUint32(0, body.length);
    plain.set(body, 4);
    const salt = crypto.getRandomValues(new Uint8Array(16));
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const k = await key(password, salt, "encrypt");
    const ct = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv, additionalData: AAD }, k, plain));
    plain.fill(0);
    return `s1.${b64u(salt)}.${b64u(iv)}.${b64u(ct)}`;
  }

  async function open(token, password) {
    const [v, s, i, c] = token.split(".");
    if (v !== "s1" || !s || !i || !c) throw new Error("This link isn't a sealed message, or it got cut off.");
    const k = await key(password, unb64u(s), "decrypt");
    let plain;
    try { plain = new Uint8Array(await crypto.subtle.decrypt({ name: "AES-GCM", iv: unb64u(i), additionalData: AAD }, k, unb64u(c))); }
    catch { throw new Error("Wrong password, or the link was changed or cut off."); }
    const n = new DataView(plain.buffer).getUint32(0);
    const text = dec.decode(plain.subarray(4, 4 + n));
    plain.fill(0);
    return text;
  }

  // rough strength: bits of a password drawn uniformly from the character classes it uses
  function bits(pw) {
    if (/^[a-hj-km-np-z2-9]{5}(-[a-hj-km-np-z2-9]{5}){4}$/.test(pw)) return 125;   // our own generator
    let pool = 0;
    if (/[a-z]/.test(pw)) pool += 26;
    if (/[A-Z]/.test(pw)) pool += 26;
    if (/[0-9]/.test(pw)) pool += 10;
    if (/[^a-zA-Z0-9]/.test(pw)) pool += 33;
    let b = pw.length * Math.log2(Math.max(pool, 1));
    if (/(.)\1\1/.test(pw) || /^(password|123|qwerty|letmein)/i.test(pw)) b *= 0.5;
    return Math.round(b);
  }
  function generate() {                                              // 25 chars of base32 = 125 bits
    const A = "abcdefghjkmnpqrstuvwxyz23456789";
    const r = crypto.getRandomValues(new Uint8Array(25));
    return [...r].map((x) => A[x % A.length]).join("").match(/.{5}/g).join("-");
  }

  const token = location.hash.slice(1);
  const show = (id) => { for (const s of document.querySelectorAll(".sc-step")) s.hidden = s.id !== id; };

  // ---- seal ---------------------------------------------------------------------
  if (!token) {
    show("sc-make");
    const msg = $("sc-msg"), pw = $("sc-pw"), meter = $("sc-meter"), count = $("sc-count");
    const update = () => {
      const b = bits(pw.value);
      meter.dataset.level = !pw.value ? "" : b < 50 ? "weak" : b < 80 ? "ok" : "strong";
      meter.textContent = !pw.value ? "" : b < 50 ? `weak password (~${b} bits) — easy to guess offline` : b < 80 ? `ok (~${b} bits)` : `strong (~${b} bits)`;
      count.textContent = `${msg.value.length} / ${MAX_CHARS}`;
    };
    msg.maxLength = MAX_CHARS;
    msg.addEventListener("input", update); pw.addEventListener("input", update);
    $("sc-gen").addEventListener("click", () => { pw.value = generate(); pw.type = "text"; update(); });
    $("sc-showpw").addEventListener("click", () => { pw.type = pw.type === "password" ? "text" : "password"; });
    $("sc-seal").addEventListener("click", async () => {
      const err = $("sc-err");
      err.textContent = "";
      if (!msg.value.trim()) { err.textContent = "Write a message first."; return; }
      if (pw.value.length < 8) { err.textContent = "Use a password of at least 8 characters (longer is better)."; return; }
      const btn = $("sc-seal"); btn.disabled = true; btn.textContent = "sealing…";
      try {
        const t = await seal(msg.value, pw.value);
        const link = `${location.origin}${location.pathname}#${t}`;
        $("sc-link").value = link;
        msg.value = ""; pw.value = ""; update();
        show("sc-done");
      } catch (e) { err.textContent = e.message; }
      btn.disabled = false; btn.textContent = "seal message →";
    });
    $("sc-copy").addEventListener("click", async () => {
      const l = $("sc-link");
      try { await navigator.clipboard.writeText(l.value); } catch { l.select(); document.execCommand("copy"); }
      $("sc-copy").textContent = "copied";
      setTimeout(() => { $("sc-copy").textContent = "copy link"; }, 1500);
    });
    $("sc-again").addEventListener("click", () => show("sc-make"));
    update();
    return;
  }

  // ---- open ---------------------------------------------------------------------
  show("sc-open");
  const form = $("sc-unlock");
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const pw = $("sc-opw"), err = $("sc-oerr"), btn = form.querySelector("button");
    err.textContent = ""; btn.disabled = true; btn.textContent = "opening…";
    try {
      const text = await open(token, pw.value);
      pw.value = "";
      $("sc-out").textContent = text;                                  // text only, never HTML
      show("sc-read");
    } catch (e2) { err.textContent = e2.message; }
    btn.disabled = false; btn.textContent = "open →";
  });
  $("sc-forget").addEventListener("click", () => {
    $("sc-out").textContent = "";
    history.replaceState(null, "", location.pathname);               // drop the sealed message from the address bar
    location.reload();
  });
})();
