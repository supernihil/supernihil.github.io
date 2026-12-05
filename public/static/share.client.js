// SHARE — send files of any size straight from one browser to another over CORVAX (SPEC §15). Nothing is uploaded:
// the sender's tab serves the files, so it has to stay open while people download.
//
// Link: /tools/share#<corvax address of the sender>
// The receiver pulls 1 MiB blocks; the sender reads, hashes and sends each one only when asked, so a 3 GB file is
// shared at once and never held in memory on either side. Blocks are checked and written straight to disk: a file or
// folder the receiver picks (Chromium), else the browser's private disk (OPFS), then a normal download. A dropped
// connection resumes; a relayed one moves to a direct line as soon as it can.
const CORVAX = "https://cdn.jsdelivr.net/npm/@sloev/corvax@0.1.27/dist/corvax.min.js";

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const size = (n) => n < 1024 ? `${n} B` : n < 1048576 ? `${(n / 1024).toFixed(1)} KB` : n < 1073741824 ? `${(n / 1048576).toFixed(1)} MB` : `${(n / 1073741824).toFixed(2)} GB`;
const show = (id) => { for (const s of document.querySelectorAll(".sh-step")) s.hidden = s.id !== id; };
// .prominent-link sets display, which beats the hidden attribute: hide such buttons with style too
const reveal = (el, on) => { el.hidden = !on; el.style.display = on ? "" : "none"; };
const status = (id, text) => { $(id).textContent = text; };

let lib;
const corvax = async () => (lib ??= await import(CORVAX));

const address = location.hash.slice(1).replace(/^.*[#=]/, "");
if (!address) sender(); else receiver(address);

// ---- sender ---------------------------------------------------------------------
function sender() {
  show("sh-pick");
  const files = [];
  const drop = $("sh-drop"), input = $("sh-files");
  const list = () => {
    $("sh-chosen").innerHTML = files.map((f) => `<li><b>${esc(f.webkitRelativePath || f.name)}</b><i>${size(f.size)}</i></li>`).join("");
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
      const { Peer } = await corvax();
      const peer = await Peer.create({ mesh: 0, carry: false });   // a fresh identity per share: the link is its address
      await peer.publish();
      $("sh-link").value = `${location.origin}${location.pathname}#${peer.address}`;
      show("sh-live");
      status("sh-state", "waiting for someone to open the link · keep this tab open");
      const rows = new Map();
      let n = 0;
      const total = files.reduce((a, f) => a + f.size, 0);
      peer.share(files, {
        onconnect: ({ from, kind }) => {
          let r = rows.get(from);
          if (!r) {
            const row = document.createElement("li");
            row.innerHTML = `<b>receiver ${++n}</b><span class="sh-prog"><i style="width:0%"></i></span><em></em>`;
            $("sh-receivers").append(row);
            rows.set(from, r = { bar: row.querySelector("i"), label: row.querySelector("em"), sent: 0 });
          }
          r.label.textContent = kind === "direct" ? "connected" : "connected · relayed (slow)";
          status("sh-state", "connected · keep this tab open while they download");
        },
        onprogress: ({ from, sent }) => {
          const r = rows.get(from);
          if (!r) return;
          r.sent = Math.max(r.sent, sent);
          r.bar.style.width = `${Math.min(100, (r.sent / total) * 100)}%`;
          r.label.textContent = `${size(r.sent)} / ${size(total)}`;
        },
        onclose: ({ from }) => { const r = rows.get(from); if (r && r.sent < total) r.label.textContent = "paused"; },
      });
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

// ---- receiver -------------------------------------------------------------------
async function receiver(addr) {
  show("sh-get");
  reveal($("sh-dl"), false);                               // only once the file list is in and the button works
  status("sh-rstate", "finding the sender…");
  try {
    const { Peer, sinks, download } = await corvax();
    const peer = await Peer.create({ mesh: 0, carry: false });
    const bar = $("sh-rbar");
    let last = 0;
    const t = await peer.files(addr, {
      timeout: 15000,
      onstate: (e) => status("sh-rstate", !e.connected ? "the line dropped · reconnecting…" : e.kind === "direct" ? "connected · encrypted, peer to peer" : "connected through a relay (slow) · trying for a direct line"),
      onprogress: ({ got, total, rate }) => {
        const now = Date.now();
        if (now - last < 200 && got < total) return;
        last = now;
        bar.style.width = `${total ? (got / total) * 100 : 100}%`;
        if (got < total) status("sh-rstate", `receiving ${size(got)} / ${size(total)} · ${size(rate)}/s`);
      },
    });
    const total = t.files.reduce((a, f) => a + f.size, 0), many = t.files.length > 1;
    $("sh-incoming").innerHTML = t.files.map((f, i) => `<li id="sh-f${i}"><b>${esc(f.path || f.name)}</b><i>${size(f.size)}</i><span></span></li>`).join("");
    status("sh-rstate", `${t.files.length} file${many ? "s" : ""} · ${size(total)} · ready`);
    $("sh-dl").addEventListener("click", async () => {
      // straight to disk where the browser lets us choose (Chromium); elsewhere the private disk (OPFS), then a download
      let sinkFor = null;
      try {
        if (many && window.showDirectoryPicker) sinkFor = await sinks.folder();
        else if (!many && window.showSaveFilePicker) { const s = await sinks.pick(t.files[0]); sinkFor = () => s; }
      } catch (e) { if (e.name === "AbortError") return; }
      const picked = !!sinkFor;
      $("sh-dl").disabled = true;
      status("sh-rstate", "receiving…");
      try {
        const out = await t.save(sinkFor || sinks.auto);
        out.forEach((f, i) => {
          const span = document.querySelector(`#sh-f${i} span`);
          if (picked) { span.textContent = "saved"; return; }
          const a = Object.assign(document.createElement("a"), { href: URL.createObjectURL(f), download: t.files[i].name, textContent: "save" });
          span.append(a);
          setTimeout(() => download(f, t.files[i].name), i * 400);
        });
        bar.style.width = "100%";
        status("sh-rstate", `done · ${size(total)} received`);
      } catch (e) {
        $("sh-dl").disabled = false; $("sh-dl").textContent = "try again →";
        status("sh-rstate", e.code === "gone" ? "the sender left before the transfer finished · press try again if they come back" : `stopped: ${e.message}`);
      }
    });
    reveal($("sh-dl"), true);
  } catch (e) {
    status("sh-rstate", `Couldn't reach the sender. They may have closed their tab. (${e.code || e.message})`);
  }
}
