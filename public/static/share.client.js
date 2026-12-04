// SHARE — send files straight from one browser to another over CORVAX (encrypted WebRTC
// DataChannel, direct when possible, otherwise relayed). Nothing is uploaded or stored: the
// sender's tab is the server, so it has to stay open while people download.
//
// Link: /tools/share#<corvax address of the sender>
// Protocol on the channel: JSON text control messages + binary chunks (≤ 15 KB, so they also fit
// through a CORVAX relay frame).
const CORVAX = "https://cdn.jsdelivr.net/npm/@sloev/corvax@0.1.20/dist/corvax.min.js";
const CHUNK = 15 * 1024, HIGH = 1 << 20;

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const size = (n) => n < 1024 ? `${n} B` : n < 1048576 ? `${(n / 1024).toFixed(1)} KB` : n < 1073741824 ? `${(n / 1048576).toFixed(1)} MB` : `${(n / 1073741824).toFixed(2)} GB`;
const show = (id) => { for (const s of document.querySelectorAll(".sh-step")) s.hidden = s.id !== id; };
const status = (id, text) => { $(id).textContent = text; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

let Peer;
async function corvax() { Peer ??= (await import(CORVAX)).Peer; return Peer; }

// wait until the channel's send buffer has room (relay channels have no bufferedAmount: pace them)
async function drain(ch, n) {
  if (typeof ch.bufferedAmount === "number") {
    if (ch.bufferedAmount < HIGH) return;
    await new Promise((res) => {
      ch.bufferedAmountLowThreshold = HIGH / 4;
      const done = () => { ch.removeEventListener?.("bufferedamountlow", done); res(); };
      ch.addEventListener ? ch.addEventListener("bufferedamountlow", done) : setTimeout(res, 50);
      setTimeout(done, 2000);
    });
  } else if (n % 8 === 0) await sleep(15);
}

const address = location.hash.slice(1);
if (!address) sender(); else receiver(address);

// ---- sender ---------------------------------------------------------------------
function sender() {
  show("sh-pick");
  let files = [];
  const drop = $("sh-drop"), input = $("sh-files");
  const list = () => {
    $("sh-chosen").innerHTML = files.map((f) => `<li><b>${esc(f.name)}</b><i>${size(f.size)}</i></li>`).join("");
    $("sh-go").disabled = files.length === 0;
  };
  const add = (fl) => { for (const f of fl) if (!files.some((x) => x.name === f.name && x.size === f.size)) files.push(f); list(); };
  drop.addEventListener("click", () => input.click());
  drop.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); input.click(); } });
  input.addEventListener("change", () => { add(input.files); input.value = ""; });
  ["dragenter", "dragover"].forEach((ev) => drop.addEventListener(ev, (e) => { e.preventDefault(); drop.classList.add("over"); }));
  ["dragleave", "drop"].forEach((ev) => drop.addEventListener(ev, (e) => { e.preventDefault(); drop.classList.remove("over"); }));
  drop.addEventListener("drop", (e) => add(e.dataTransfer.files));

  $("sh-go").addEventListener("click", async () => {
    $("sh-go").disabled = true; $("sh-go").textContent = "opening the line…";
    try {
      const P = await corvax();
      const peer = await P.create();
      await peer.publish();
      const link = `${location.origin}${location.pathname}#${peer.address}`;
      $("sh-link").value = link;
      show("sh-live");
      status("sh-state", "waiting for someone to open the link · keep this tab open");
      let n = 0;
      peer.accept(({ channel }) => serve(channel, files, ++n));
      addEventListener("beforeunload", (e) => { e.preventDefault(); });
      addEventListener("pagehide", () => peer.close().catch(() => {}));
    } catch (e) {
      $("sh-go").disabled = false; $("sh-go").textContent = "make link →";
      status("sh-err", `Couldn't reach the network: ${e.message}`);
    }
  });
  $("sh-copy").addEventListener("click", async () => {
    try { await navigator.clipboard.writeText($("sh-link").value); } catch { $("sh-link").select(); document.execCommand("copy"); }
    $("sh-copy").textContent = "copied"; setTimeout(() => { $("sh-copy").textContent = "copy link"; }, 1500);
  });
}

function serve(ch, files, n) {
  const row = document.createElement("li");
  row.innerHTML = `<b>receiver ${n}</b><span class="sh-prog"><i style="width:0%"></i></span><em>connected</em>`;
  $("sh-receivers").append(row);
  status("sh-state", "connected · keep this tab open while they download");
  const bar = row.querySelector("i"), label = row.querySelector("em");
  const total = files.reduce((a, f) => a + f.size, 0);
  const send = (m) => ch.send(JSON.stringify(m));
  const start = () => send({ t: "manifest", files: files.map((f) => ({ name: f.name, size: f.size, type: f.type })) });
  if (ch.readyState === "open") start(); else ch.addEventListener ? ch.addEventListener("open", start) : (ch.onopen = start);
  ch.onmessage = async (e) => {
    if (typeof e.data !== "string") return;
    let m; try { m = JSON.parse(e.data); } catch { return; }
    if (m.t !== "get") return;
    let sent = 0, k = 0;
    for (const [i, f] of files.entries()) {
      send({ t: "file", i });
      for (let off = 0; off < f.size; off += CHUNK) {
        if (ch.readyState !== "open") { label.textContent = "disconnected"; return; }
        ch.send(await f.slice(off, off + CHUNK).arrayBuffer());
        sent += Math.min(CHUNK, f.size - off);
        await drain(ch, ++k);
        if (k % 20 === 0) { bar.style.width = `${(sent / total) * 100}%`; label.textContent = `${size(sent)} / ${size(total)}`; }
      }
      send({ t: "end", i });
    }
    bar.style.width = "100%"; label.textContent = `sent ${size(total)}`;
  };
  ch.onclose = () => { if (!/sent/.test(label.textContent)) label.textContent = "left"; };
}

// ---- receiver -------------------------------------------------------------------
async function receiver(addr) {
  show("sh-get");
  status("sh-rstate", "finding the sender…");
  try {
    const P = await corvax();
    const peer = await P.create();
    await peer.publish();                                  // the sender answers through our own address
    const { channel: ch } = await peer.connect(addr, { timeout: 15000 });
    status("sh-rstate", "connected · encrypted, peer to peer");
    let manifest = null, cur = -1, parts = [], got = 0, total = 0;
    const blobs = [];
    const bar = $("sh-rbar");
    ch.onmessage = (e) => {
      if (typeof e.data === "string") {
        const m = JSON.parse(e.data);
        if (m.t === "manifest") {
          manifest = m.files; total = manifest.reduce((a, f) => a + f.size, 0);
          $("sh-incoming").innerHTML = manifest.map((f, i) => `<li id="sh-f${i}"><b>${esc(f.name)}</b><i>${size(f.size)}</i><span></span></li>`).join("");
          $("sh-dl").hidden = false;
          status("sh-rstate", `${manifest.length} file${manifest.length > 1 ? "s" : ""} · ${size(total)} · ready`);
        } else if (m.t === "file") { cur = m.i; parts = []; }
        else if (m.t === "end") {
          const f = manifest[m.i];
          const blob = new Blob(parts, { type: f.type || "application/octet-stream" });
          parts = [];
          blobs[m.i] = blob;
          const span = document.querySelector(`#sh-f${m.i} span`);
          if (blob.size === f.size) {
            const a = Object.assign(document.createElement("a"), { href: URL.createObjectURL(blob), download: f.name, textContent: "save" });
            span.append(a);
            a.click();
          } else span.textContent = "incomplete";
          if (blobs.filter(Boolean).length === manifest.length) status("sh-rstate", `done · ${size(total)} received`);
        }
        return;
      }
      parts.push(e.data);
      got += e.data.byteLength;
      if (parts.length % 20 === 0 || got === total) {
        bar.style.width = `${(got / total) * 100}%`;
        status("sh-rstate", `receiving ${size(got)} / ${size(total)}`);
      }
    };
    ch.onclose = () => { if (got < total) status("sh-rstate", "the sender left before the transfer finished"); };
    $("sh-dl").addEventListener("click", () => {
      $("sh-dl").disabled = true;
      ch.send(JSON.stringify({ t: "get" }));
      status("sh-rstate", "receiving…");
    });
  } catch (e) {
    status("sh-rstate", `Couldn't reach the sender. They may have closed their tab. (${e.message})`);
  }
}
