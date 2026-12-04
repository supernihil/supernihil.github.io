// TAPE — make a piece of audio sound like a worn-out VHS/cassette tape.
// Everything runs in the browser (Web Audio API, OfflineAudioContext); nothing is uploaded.
(() => {
  // Fixed "warm retro" settings: slow detuning, occasional gentle wobble.
  const state = {
    noise: 12, tape: 38, wobble: 28, stereo: 22, imper: 18, tone: 48,
    noiseType: "pink",
    tapeInsert: true,
    slowedReverb: true,
  };

  /** @type {{ file: File, status: string, progress: number, blob?: Blob, error?: string, stallTime?: number }[]} */
  let queue = [];
  let processing = false;

  const $ = (id) => document.getElementById(id);
  const dropzone = $("tp-drop"), fileInput = $("tp-files"), fileList = $("tp-list");
  const processBtn = $("tp-process"), zipBtn = $("tp-zip"), clearBtn = $("tp-clear");
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

  function fmtTC(sec) {
    if (sec == null || !isFinite(sec)) return "—";
    return `${Math.floor(sec / 60)}:${String(Math.floor(sec % 60)).padStart(2, "0")}.${Math.floor((sec % 1) * 10)}`;
  }

  function renderList() {
    fileList.hidden = queue.length === 0;
    fileList.innerHTML = queue.map((item, i) => {
      const cls = item.status;
      const st = item.status === "done" ? "done" : item.status === "error" ? (item.error || "error")
        : item.status === "working" ? `${Math.round(item.progress)}%` : "waiting";
      const note = item.status === "done"
        ? `<div class="tp-note">${item.stallTime != null ? `motor stall ≈ ${fmtTC(item.stallTime)}` : "no hard stall this pass"}</div>` : "";
      return `<div class="tp-row">
        <div class="tp-name-wrap">
          <div class="tp-name" title="${esc(item.file.name)}">${esc(item.file.name)}</div>
          ${item.status === "working" ? `<div class="tp-bar"><div style="width:${item.progress}%"></div></div>` : ""}
          ${note}
        </div>
        <div class="tp-status ${cls}">${esc(st)}</div>
        <div>${item.blob ? `<button type="button" class="tp-dl" data-idx="${i}">download</button>` : ""}</div>
      </div>`;
    }).join("");
    fileList.querySelectorAll(".tp-dl").forEach((btn) => btn.addEventListener("click", () => {
      const item = queue[+btn.dataset.idx];
      if (item?.blob) save(item.blob, item.file.name.replace(/\.[^.]+$/, "") + "-tape.wav");
    }));
    processBtn.disabled = processing || queue.length === 0 || queue.every((q) => q.status === "done");
    zipBtn.disabled = !queue.some((q) => q.blob);
    clearBtn.disabled = processing || queue.length === 0;
  }

  function save(blob, name) {
    const url = URL.createObjectURL(blob);
    const a = Object.assign(document.createElement("a"), { href: url, download: name });
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  }

  // ── file intake ────────────────────────────────────────────
  const AUDIO_EXT = /\.(mp3|wav|flac|m4a|ogg|aiff?|aac|webm)$/i;
  function addFiles(list) {
    for (const f of Array.from(list).filter((f) => AUDIO_EXT.test(f.name) || f.type.startsWith("audio/"))) {
      if (!queue.some((q) => q.file.name === f.name && q.file.size === f.size)) queue.push({ file: f, status: "waiting", progress: 0 });
    }
    renderList();
  }
  dropzone.addEventListener("click", () => fileInput.click());
  dropzone.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); fileInput.click(); } });
  fileInput.addEventListener("change", () => { addFiles(fileInput.files); fileInput.value = ""; });
  ["dragenter", "dragover"].forEach((ev) => dropzone.addEventListener(ev, (e) => { e.preventDefault(); dropzone.classList.add("over"); }));
  ["dragleave", "drop"].forEach((ev) => dropzone.addEventListener(ev, (e) => { e.preventDefault(); dropzone.classList.remove("over"); }));
  dropzone.addEventListener("drop", (e) => {
    const items = e.dataTransfer.items;
    if (items?.length && items[0].webkitGetAsEntry) {
      const entries = [...items].map((it) => it.webkitGetAsEntry()).filter(Boolean);
      collectEntries(entries).then(addFiles);
    } else addFiles(e.dataTransfer.files);
  });
  async function collectEntries(entries) {
    const files = [];
    async function walk(entry) {
      if (entry.isFile) files.push(await new Promise((res, rej) => entry.file(res, rej)));
      else if (entry.isDirectory) {
        const reader = entry.createReader();
        let batch;
        do { batch = await new Promise((res, rej) => reader.readEntries(res, rej)); for (const e of batch) await walk(e); } while (batch.length);
      }
    }
    for (const e of entries) await walk(e);
    return files;
  }

  $("tp-insert").addEventListener("change", (e) => { state.tapeInsert = e.target.checked; });
  $("tp-slow").addEventListener("change", (e) => { state.slowedReverb = e.target.checked; });
  clearBtn.addEventListener("click", () => { if (processing) return; for (const q of queue) q.blob = null; queue = []; renderList(); });

  // ── DSP (adapted from original client script) ────────────
  function makeShaperCurve(amount) {
    const k = amount * 6;
    const n = 1024;
    const curve = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const x = (i / (n - 1)) * 2 - 1;
      curve[i] = k > 0 ? Math.tanh(x * (1 + k)) / Math.tanh(1 + k) : x;
    }
    return curve;
  }

  function buildNoiseBuffer(ctx, type, seconds = 4) {
    const len = Math.floor(ctx.sampleRate * seconds);
    const buf = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let c = 0; c < 2; c++) {
      const d = buf.getChannelData(c);
      if (type === "white") {
        for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
      } else if (type === "pink") {
        let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
        for (let i = 0; i < len; i++) {
          const w = Math.random() * 2 - 1;
          b0 = 0.99886 * b0 + w * 0.0555179;
          b1 = 0.99332 * b1 + w * 0.0750759;
          b2 = 0.96900 * b2 + w * 0.1538520;
          b3 = 0.86650 * b3 + w * 0.3104856;
          b4 = 0.55000 * b4 + w * 0.5329522;
          b5 = -0.7616 * b5 - w * 0.0168980;
          d[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362) * 0.11;
          b6 = w * 0.115926;
        }
      } else { // brown
        let last = 0;
        for (let i = 0; i < len; i++) {
          const w = Math.random() * 2 - 1;
          last = (last + 0.02 * w) / 1.02;
          d[i] = last * 3.5;
        }
      }
    }
    return buf;
  }

  /**
   * Find first sample above threshold (leading silence trim).
   * Returns sample index, or 0 if none found.
   */
  function findFirstSound(buffer, threshold = 0.008) {
    const ch0 = buffer.getChannelData(0);
    const step = Math.max(1, Math.floor(buffer.sampleRate / 200)); // ~5 ms steps
    for (let i = 0; i < ch0.length; i += step) {
      if (Math.abs(ch0[i]) >= threshold) {
        // back up a tiny bit so we don't clip the transient
        return Math.max(0, i - Math.floor(buffer.sampleRate * 0.02));
      }
    }
    return 0;
  }

  /**
   * Offline render of one AudioBuffer with the VHS chain.
   * Returns a new AudioBuffer.
   */
  /** Synthetic impulse response for a mild room reverb */
  function makeReverbIR(ctx, seconds = 1.8) {
    const len = Math.floor(ctx.sampleRate * seconds);
    const ir = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let c = 0; c < 2; c++) {
      const d = ir.getChannelData(c);
      for (let i = 0; i < len; i++) {
        // exponential decay noise
        const t = i / ctx.sampleRate;
        d[i] = (Math.random() * 2 - 1) * Math.exp(-t * 2.8) * (c === 0 ? 1 : 0.92);
      }
      // simple early reflection bump
      const early = Math.floor(0.018 * ctx.sampleRate);
      if (early < len) d[early] += 0.35 * (c === 0 ? 1 : -0.3);
    }
    return ir;
  }

  async function processBuffer(sourceBuffer, params) {
    const { noise, tape, wobble, stereo, imper, tone, noiseType, tapeInsert, slowedReverb } = params;
    const n = noise / 100, t = tape / 100, w = wobble / 100;
    const s = stereo / 100, imp = imper / 100, tn = tone / 100;
    const baseRate = slowedReverb ? 0.75 : 1.0;

    const sampleRate = sourceBuffer.sampleRate;
    let workBuffer = sourceBuffer;

    // ── Tape insert: trim silence + cut ~1s so spin-up has real audio ──
    if (tapeInsert) {
      // 1) skip pure leading silence
      let startSample = findFirstSound(sourceBuffer);
      // 2) then skip another ~1s of content so the slow-start
      //    has audible material under it (user prefers this)
      const skipContent = Math.floor(sampleRate * 1.0);
      startSample = Math.min(
        startSample + skipContent,
        Math.max(0, sourceBuffer.length - sampleRate * 2) // leave at least ~2s
      );
      if (startSample > 0) {
        const newLen = sourceBuffer.length - startSample;
        const trimmed = new AudioBuffer({
          numberOfChannels: sourceBuffer.numberOfChannels,
          length: newLen,
          sampleRate,
        });
        for (let c = 0; c < sourceBuffer.numberOfChannels; c++) {
          trimmed.copyToChannel(
            sourceBuffer.getChannelData(c).subarray(startSample),
            c
          );
        }
        workBuffer = trimmed;
      }
    }

    const duration = workBuffer.duration;
    const length = workBuffer.length;
    // Extra samples: spin-up stretch + slowed rate + reverb tail
    let extraSec = 0.3;
    if (tapeInsert) extraSec += 1.4;
    if (slowedReverb) extraSec += duration * (1 / baseRate - 1) + 1.5;
    else if (tapeInsert) extraSec += 0.5;
    const offlineLen = Math.ceil(length / baseRate + sampleRate * extraSec);
    const offline = new OfflineAudioContext(2, offlineLen, sampleRate);

    // Source
    const src = offline.createBufferSource();
    src.buffer = workBuffer;
    src.playbackRate.value = baseRate;

    // ── Tape insert: motor spin-up from near-zero ──────────
    let rateCursor = 0;
    if (tapeInsert) {
      const spinUp = 1.35;
      src.playbackRate.setValueAtTime(0.08 * baseRate, 0);
      const steps = 32;
      const curve = new Float32Array(steps);
      for (let i = 0; i < steps; i++) {
        const p = i / (steps - 1);
        const e = p * p;
        const e2 = e * e * (3 - 2 * e);
        curve[i] = (0.08 + e2 * 0.92) * baseRate;
      }
      src.playbackRate.setValueCurveAtTime(curve, 0, spinUp);
      rateCursor = spinUp;
    }

    // ── Rare hard stall: motor grinds to a halt, then wobbly restart ──
    // ~35% chance on tracks > 12s, otherwise rarer
    let stallTime = null;
    const stallChance = duration > 12 ? 0.38 : 0.18;
    if (Math.random() < stallChance && duration > 6) {
      // place stall somewhere in the middle 60% of the track
      const earliest = Math.max(rateCursor + 1.5, duration * 0.15);
      const latest = duration * 0.75;
      if (latest > earliest + 2) {
        stallTime = earliest + Math.random() * (latest - earliest);
        const windDownDur = 0.75 + Math.random() * 0.55;  // slow wobbly die-down
        const haltDur = 0.2 + Math.random() * 0.25;       // near-stop pause
        const recoverDur = 0.95 + Math.random() * 0.75;   // wobbly climb back

        // Slow wobbly speed decrease (motor losing power unevenly)
        const windSteps = 14;
        src.playbackRate.setValueAtTime(baseRate, stallTime);
        for (let i = 1; i <= windSteps; i++) {
          const p = i / windSteps;
          const e = p * p;
          const base = 1.0 - e * 0.96;
          const jitter = Math.sin(p * Math.PI * 5.5) * 0.09 * (1 - p * 0.4)
                       + (Math.random() - 0.5) * 0.05;
          const val = Math.max(0.03, Math.min(1.0, base + jitter)) * baseRate;
          src.playbackRate.linearRampToValueAtTime(val, stallTime + p * windDownDur);
        }

        // brief near-stop
        const haltStart = stallTime + windDownDur;
        src.playbackRate.linearRampToValueAtTime(0.025 * baseRate, haltStart + haltDur * 0.5);

        // Wobbly restart
        const recStart = haltStart + haltDur;
        const wobbleSteps = 12;
        for (let i = 0; i <= wobbleSteps; i++) {
          const p = i / wobbleSteps;
          const base = 0.04 + (1 - Math.pow(1 - p, 1.55)) * 0.96;
          const jitter = Math.sin(p * Math.PI * 4.2) * 0.1 * (1 - p)
                       + (Math.random() - 0.5) * 0.06 * (1 - p * 0.5);
          const val = Math.max(0.03, Math.min(1.06, base + jitter)) * baseRate;
          const t = recStart + p * recoverDur;
          if (i === 0) src.playbackRate.setValueAtTime(val, t);
          else src.playbackRate.linearRampToValueAtTime(val, t);
        }
        src.playbackRate.linearRampToValueAtTime(baseRate, recStart + recoverDur + 0.2);
      }
    }

    // Waveshaper
    const sh = offline.createWaveShaper();
    sh.oversample = "2x";
    sh.curve = makeShaperCurve(t * 0.85);

    // Lowpass (tape high-roll-off)
    const lp = offline.createBiquadFilter();
    lp.type = "lowpass";
    lp.frequency.value = 18000 - t * 9000;
    lp.Q.value = 0.2;

    // Wow + Flutter delay — custom mod with occasional motor brownouts
    const dN = offline.createDelay(0.08);
    dN.delayTime.value = 0.006;

    // Irregular modulation: slow drift + light flutter, plus brief
    // dramatic slow-downs (tape motor losing power for a moment)
    const modLen = offlineLen;
    const modBuf = offline.createBuffer(1, modLen, sampleRate);
    const modData = modBuf.getChannelData(0);
    const baseDelay = 0.006;

    const brownouts = [];
    const numBrownouts = Math.max(1, Math.floor(duration / 7) + (Math.random() > 0.4 ? 1 : 0));
    for (let b = 0; b < numBrownouts; b++) {
      const start = 1.5 + Math.random() * Math.max(0.5, duration - 4);
      const len = 0.35 + Math.random() * 0.9;       // 0.35–1.25 s
      const depth = 0.55 + Math.random() * 0.45;    // how hard it sags
      brownouts.push({ start, end: start + len, depth });
    }

    for (let i = 0; i < modLen; i++) {
      const t = i / sampleRate;

      // Base slow wow (lazy detuning)
      const wow = Math.sin(2 * Math.PI * 0.17 * t) * 0.55
                + Math.sin(2 * Math.PI * 0.09 * t) * 0.35;

      // Light flutter
      const flutter = Math.sin(2 * Math.PI * 3.6 * t) * 0.18
                    + Math.sin(2 * Math.PI * 5.1 * t) * 0.08;

      let mod = wow * 0.0075 + flutter * 0.0014;

      // Motor brownouts — extra delay = pitch drops for a moment
      for (const bo of brownouts) {
        if (t >= bo.start && t <= bo.end) {
          const p = (t - bo.start) / (bo.end - bo.start);
          // raised-cosine ease in/out
          const env = 0.5 - 0.5 * Math.cos(
            Math.PI * Math.min(1, Math.max(0, p < 0.5 ? p * 2 : (1 - p) * 2))
          );
          mod += env * bo.depth * 0.018 * (0.7 + 0.3 * Math.sin(2 * Math.PI * 1.4 * t));
        }
      }

      modData[i] = baseDelay + mod * w;
    }

    const modSrc = offline.createBufferSource();
    modSrc.buffer = modBuf;
    modSrc.connect(dN.delayTime);

    // Stereo pan
    const panN = offline.createStereoPanner();
    const panLFO = offline.createOscillator();
    panLFO.frequency.value = 0.3;
    const panG = offline.createGain();
    panG.gain.value = 0.9 * s;
    panLFO.connect(panG).connect(panN.pan);

    // Tone shelves
    const lo = offline.createBiquadFilter();
    lo.type = "lowshelf";
    lo.frequency.value = 250;
    lo.gain.value = (0.5 - tn) * 10;

    const hi = offline.createBiquadFilter();
    hi.type = "highshelf";
    hi.frequency.value = 4000;
    hi.gain.value = (tn - 0.5) * 14;

    // Output gain + drift
    const out = offline.createGain();
    const driftBase = 1 - 0.06 * imp;
    out.gain.value = driftBase;

    const drLFO = offline.createOscillator();
    drLFO.frequency.value = 0.15;
    const drG = offline.createGain();
    drG.gain.value = 0.12 * imp;
    drLFO.connect(drG).connect(out.gain);

    // Hum
    const hum = offline.createOscillator();
    hum.frequency.value = 60;
    const humG = offline.createGain();
    humG.gain.value = 0.04 * imp;
    hum.connect(humG).connect(out);

    // Noise
    const noiseBuf = buildNoiseBuffer(offline, noiseType);
    const nSrc = offline.createBufferSource();
    nSrc.buffer = noiseBuf;
    nSrc.loop = true;
    const nHP = offline.createBiquadFilter();
    nHP.type = "highpass";
    nHP.frequency.value = 200;
    const nG = offline.createGain();
    nG.gain.value = 0.35 * n;
    nSrc.connect(nHP).connect(nG).connect(out);

    // Wire
    src.connect(sh);
    sh.connect(lp);
    lp.connect(dN);
    dN.connect(panN);
    panN.connect(lo);
    lo.connect(hi);
    hi.connect(out);

    // Slight reverb (when slowed+reverb is on)
    if (slowedReverb) {
      const dry = offline.createGain();
      dry.gain.value = 0.78;
      const wet = offline.createGain();
      wet.gain.value = 0.28;
      const conv = offline.createConvolver();
      conv.buffer = makeReverbIR(offline, 1.9);
      // mild lowpass on wet so it stays soft
      const wetLP = offline.createBiquadFilter();
      wetLP.type = "lowpass";
      wetLP.frequency.value = 5500;

      out.connect(dry).connect(offline.destination);
      out.connect(conv);
      conv.connect(wetLP).connect(wet).connect(offline.destination);
    } else {
      out.connect(offline.destination);
    }

    [modSrc, panLFO, drLFO, hum, nSrc].forEach((o) => o.start(0));
    src.start(0);

    const rendered = await offline.startRendering();
    // Convert stall time to approximate position in the output file
    let outStall = stallTime;
    if (outStall != null && baseRate < 1) {
      outStall = outStall / baseRate;
      if (tapeInsert) outStall += 0.4; // rough spin-up offset
    }
    return { buffer: rendered, stallTime: outStall };
  }

  // ── WAV encoder (16-bit) ─────────────────────────────────
  function audioBufferToWav(buffer) {
    const numCh = buffer.numberOfChannels;
    const sr = buffer.sampleRate;
    const len = buffer.length;
    const bytesPerSample = 2;
    const blockAlign = numCh * bytesPerSample;
    const dataSize = len * blockAlign;
    const ab = new ArrayBuffer(44 + dataSize);
    const view = new DataView(ab);

    const writeStr = (off, str) => {
      for (let i = 0; i < str.length; i++) view.setUint8(off + i, str.charCodeAt(i));
    };
    writeStr(0, "RIFF");
    view.setUint32(4, 36 + dataSize, true);
    writeStr(8, "WAVE");
    writeStr(12, "fmt ");
    view.setUint32(16, 16, true);
    view.setUint16(20, 1, true);
    view.setUint16(22, numCh, true);
    view.setUint32(24, sr, true);
    view.setUint32(28, sr * blockAlign, true);
    view.setUint16(32, blockAlign, true);
    view.setUint16(34, 16, true);
    writeStr(36, "data");
    view.setUint32(40, dataSize, true);

    let offset = 44;
    const channels = [];
    for (let c = 0; c < numCh; c++) channels.push(buffer.getChannelData(c));
    for (let i = 0; i < len; i++) {
      for (let c = 0; c < numCh; c++) {
        let s = Math.max(-1, Math.min(1, channels[c][i]));
        view.setInt16(offset, s < 0 ? s * 0x8000 : s * 0x7fff, true);
        offset += 2;
      }
    }
    return new Blob([ab], { type: "audio/wav" });
  }

  // ── Decode helper ────────────────────────────────────────
  async function decodeFile(file) {
    const ab = await file.arrayBuffer();
    const ctx = new (window.AudioContext || window.webkitAudioContext)();
    try {
      const buf = await ctx.decodeAudioData(ab.slice(0));
      await ctx.close();
      return buf;
    } catch (e) {
      await ctx.close();
      throw e;
    }
  }

  // ── batch ──────────────────────────────────────────────────
  processBtn.addEventListener("click", async () => {
    if (processing) return;
    processing = true;
    renderList();
    const params = { ...state };
    for (const item of queue) {
      if (item.status === "done" && item.blob) continue;
      item.status = "working"; item.progress = 5; item.error = null; renderList();
      try {
        item.progress = 15; renderList();
        const decoded = await decodeFile(item.file);
        item.progress = 35; renderList();
        const result = await processBuffer(decoded, params);
        item.progress = 80; renderList();
        item.blob = audioBufferToWav(result.buffer);
        item.stallTime = result.stallTime;
        item.status = "done"; item.progress = 100;
      } catch (err) {
        console.error(err);
        item.status = "error"; item.error = err.message || "failed";
      }
      renderList();
      await new Promise((r) => setTimeout(r, 30));
    }
    processing = false;
    renderList();
  });

  // ── zip (JSZip is only loaded when needed) ───────────────────
  const loadZip = () => window.JSZip ? Promise.resolve(window.JSZip) : new Promise((res, rej) => {
    const s = Object.assign(document.createElement("script"), { src: "https://cdnjs.cloudflare.com/ajax/libs/jszip/3.10.1/jszip.min.js" });
    s.onload = () => res(window.JSZip); s.onerror = rej;
    document.head.append(s);
  });
  zipBtn.addEventListener("click", async () => {
    const done = queue.filter((q) => q.blob);
    if (!done.length) return;
    zipBtn.disabled = true; zipBtn.textContent = "zipping…";
    try {
      const JSZip = await loadZip();
      const zip = new JSZip();
      for (const q of done) zip.file(q.file.name.replace(/\.[^.]+$/, "") + "-tape.wav", q.blob);
      save(await zip.generateAsync({ type: "blob" }), "tape-batch.zip");
    } finally { zipBtn.textContent = "download zip"; zipBtn.disabled = false; }
  });

  renderList();
})();
