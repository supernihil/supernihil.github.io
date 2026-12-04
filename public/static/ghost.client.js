// GHOST EDITOR — somebody is slowly editing this text in an old word processor.
// A caret wanders through the text, makes typos, deletes words, inserts words picked
// by a word-level Markov chain built from the page itself, and pastes things back.
// The more the text has drifted, the more likely the next action is a repair, so over
// time the text hovers around the original (or around the current "goal" phrase).
//
//   <div data-ghost>…</div>                       edit the text inside (links are left alone)
//   <p data-ghost-goals='["a","b"]'>a</p>          keep rewriting towards one phrase, then the next
//
// It also has a FORMAT menu nobody should have given it: it selects a few words and re-sets them
// as Unicode lookalikes (upside down, mirrored, fraktur, script, monospace, double-struck, small
// caps, bubbles, squares, superscript, fullwidth vaporwave, strikethrough, zalgo…). Repairs either
// retype the words or select them and quietly "clear formatting" back to plain text.

const NEAR = {
  q: "wa", w: "qes", e: "wrd", r: "etf", t: "ryg", y: "tuh", u: "yij", i: "uok", o: "ipl", p: "o",
  a: "qsz", s: "adw", d: "sfe", f: "dgr", g: "fht", h: "gjy", j: "hku", k: "jli", l: "ko",
  z: "xa", x: "zcs", c: "xvd", v: "cbf", b: "vng", n: "bmh", m: "nj",
};
const WORD = /[\p{L}\p{N}][\p{L}\p{N}'’-]*/gu;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const rand = (a, b) => a + Math.random() * (b - a);
const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];

// ---- Unicode "fonts" ----------------------------------------------------------------
const AZ = "abcdefghijklmnopqrstuvwxyz";
const cp = (n) => String.fromCodePoint(n);
const offsetFont = (upper, lower, digit = null, holes = {}) => (ch) => {
  if (holes[ch]) return holes[ch];
  const c = ch.charCodeAt(0);
  if (c >= 65 && c <= 90) return cp(upper + c - 65);
  if (c >= 97 && c <= 122) return cp(lower + c - 97);
  if (digit && c >= 48 && c <= 57) return cp(digit + c - 48);
  return ch;
};
const tableFont = (lower, upper = null) => {
  const lo = [...lower], up = upper ? [...upper] : null;
  return (ch) => {
    const i = AZ.indexOf(ch.toLowerCase());
    if (i < 0) return ch;
    return ch === ch.toLowerCase() || !up ? lo[i] : up[i];
  };
};
const FONTS = {
  script: offsetFont(0x1d4d0, 0x1d4ea),
  fraktur: offsetFont(0x1d56c, 0x1d586),
  mono: offsetFont(0x1d670, 0x1d68a, 0x1d7f6),
  sans: offsetFont(0x1d5d4, 0x1d5ee, 0x1d7ec),
  italic: offsetFont(0x1d608, 0x1d622),
  outline: offsetFont(0x1d538, 0x1d552, 0x1d7d8, { C: "ℂ", H: "ℍ", N: "ℕ", P: "ℙ", Q: "ℚ", R: "ℝ", Z: "ℤ" }),
  bubble: (ch) => /[a-z]/.test(ch) ? cp(0x24d0 + ch.charCodeAt(0) - 97) : /[A-Z]/.test(ch) ? cp(0x24b6 + ch.charCodeAt(0) - 65)
    : /[1-9]/.test(ch) ? cp(0x2460 + ch.charCodeAt(0) - 49) : ch === "0" ? "⓪" : ch,
  square: (ch) => /[a-z]/i.test(ch) ? cp(0x1f170 + ch.toUpperCase().charCodeAt(0) - 65) : ch,
  smallcaps: tableFont("ᴀʙᴄᴅᴇꜰɢʜɪᴊᴋʟᴍɴᴏᴘǫʀꜱᴛᴜᴠᴡxʏᴢ"),
  tiny: tableFont("ᵃᵇᶜᵈᵉᶠᵍʰⁱʲᵏˡᵐⁿᵒᵖqʳˢᵗᵘᵛʷˣʸᶻ", "ᴬᴮᶜᴰᴱᶠᴳᴴᴵᴶᴷᴸᴹᴺᴼᴾQᴿˢᵀᵁⱽᵂˣʸᶻ"),
  vapor: (ch) => ch === " " ? "\u3000" : ch > " " && ch <= "~" ? cp(ch.charCodeAt(0) + 0xfee0) : ch,
  strike: (ch) => ch === " " ? ch : ch + "\u0336",
  under: (ch) => ch === " " ? ch : ch + "\u0332",
};
// every styled glyph -> its plain letter, for "clear formatting"
const PLAIN = new Map();
for (const [name, f] of Object.entries(FONTS)) {
  if (name === "strike" || name === "under") continue;
  for (const ch of AZ + AZ.toUpperCase() + "0123456789") { const g = f(ch); if (g !== ch && g > "~" && !PLAIN.has(g)) PLAIN.set(g, ch); }
}
const FLIP_FROM = AZ + AZ.toUpperCase() + "0123456789.,'!?&()[]{}<>_;\"";
const FLIP_TO = [..."ɐqɔpǝɟƃɥᴉɾʞןɯuodbɹsʇnʌʍxʎz∀ꓭƆꓷƎℲ⅁HIſꓘ⅂WNOԀΌꓤSꓕՈΛMX⅄Z0ƖᄅƐㄣϛ9ㄥ86˙'‚¡¿⅋)(][}{><‾؛„"];
const FLIP = new Map([...FLIP_FROM].map((c, i) => [c, FLIP_TO[i]]));
const UNFLIP = new Map([...FLIP].map(([a, b]) => [b, a]));
const MARKS = /[\u0300-\u036f\u0489]/g;
const ZALGO = [..."\u030d\u030e\u0304\u0305\u033f\u0311\u0306\u0310\u0352\u0357\u0351\u0307\u0308\u030a\u0342\u0343\u0344\u034a\u034b\u034c\u0303\u0302\u030c\u0350\u0300\u0301\u030b\u030f\u0312\u0313\u0314\u033d\u0309\u0363\u0364\u0365\u0366\u0367\u0368\u0369\u036a\u036b\u036c\u036d\u036e\u036f\u033e\u035b\u0346\u031a\u0316\u0317\u0318\u0319\u031c\u031d\u031e\u031f\u0320\u0324\u0325\u0326\u0329\u032a\u032b\u032c\u032d\u032e\u032f\u0330\u0331\u0332\u0333\u0339\u033a\u033b\u033c\u0345\u0347\u0348\u0349\u034d\u034e\u0353\u0354\u0355\u0356\u0359\u035a\u0323\u0334\u0335\u0336\u0337\u0338"];
const flip = (t) => [...t].map((c) => FLIP.get(c) ?? c).reverse().join("");
const unflip = (t) => [...t.replace(MARKS, "")].reverse().map((c) => UNFLIP.get(c) ?? c).join("");
const unstyle = (t) => [...t.replace(MARKS, "")].map((c) => c === "\u3000" ? " " : PLAIN.get(c) ?? (c >= "\uff01" && c <= "\uff5e" ? cp(c.codePointAt(0) - 0xfee0) : c)).join("");
const styled = (t) => /[\ud800-\udfff\u0300-\u036f\u0489\u3000\uff01-\uff5e\u1d00-\u1dbf\u2460-\u24ff]/.test(t) || [...t].some((c) => UNFLIP.has(c) && !FLIP.has(c));

function words(text) {
  const out = [];
  for (const m of text.matchAll(WORD)) out.push({ s: m.index, e: m.index + m[0].length, w: m[0] });
  return out;
}

function chain(corpus) {
  const next = new Map(), all = [];
  const toks = corpus.match(WORD) || [];
  for (let i = 0; i < toks.length; i++) {
    const a = toks[i].toLowerCase();
    all.push(toks[i]);
    if (i + 1 < toks.length) (next.get(a) || next.set(a, []).get(a)).push(toks[i + 1]);
  }
  return { after: (w) => pick(next.get(String(w).toLowerCase()) || all), any: () => pick(all) };
}

function typo(w) {
  if (w.length < 3) return w + w.at(-1);
  const i = 1 + Math.floor(Math.random() * (w.length - 2));
  const kind = Math.random();
  if (kind < 0.3) return w.slice(0, i) + w[i + 1] + w[i] + w.slice(i + 2);           // swap
  if (kind < 0.5) return w.slice(0, i) + w.slice(i + 1);                              // drop
  if (kind < 0.7) return w.slice(0, i) + w[i] + w.slice(i);                           // double
  const c = w[i].toLowerCase(), n = NEAR[c];
  if (!n) return w.slice(0, i) + w[i] + w.slice(i);
  const r = pick(n);
  return w.slice(0, i) + (w[i] === c ? r : r.toUpperCase()) + w.slice(i + 1);         // fat finger
}

class Ghost {
  constructor(root, { goals = null, pace = 1 } = {}) {
    this.root = root;
    this.pace = pace;
    this.goals = goals;
    this.goalIndex = 0;
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
      acceptNode: (n) => (n.parentElement.closest("a, script, style, .ghost-ui") || n.data.trim().length < (goals ? 1 : 24)
        ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT),
    });
    this.nodes = [];
    for (let n; (n = walker.nextNode());) this.nodes.push({ node: n, goal: n.data });
    if (!this.nodes.length) return;
    if (goals) this.nodes = [this.nodes[0]];
    this.mc = chain([root.textContent, ...(goals || [])].join(" "));

    if (getComputedStyle(root).position === "static") root.style.position = "relative";
    this.caret = Object.assign(document.createElement("span"), { className: "ghost-ui ghost-caret" });
    this.sel = Object.assign(document.createElement("span"), { className: "ghost-ui ghost-sel" });
    this.caret.setAttribute("aria-hidden", "true");
    this.sel.setAttribute("aria-hidden", "true");
    root.append(this.sel, this.caret);
    this.cur = this.nodes[0];
    this.pos = 0;
    this.heldSince = performance.now();
    addEventListener("resize", () => this.draw());
    this.run();
  }

  // ---- drawing ---------------------------------------------------------------
  rectAt(node, pos) {
    const r = document.createRange();
    const len = node.data.length;
    r.setStart(node, Math.min(pos, len));
    r.setEnd(node, Math.min(pos, len));
    let rect = r.getClientRects()[0];
    if (!rect && len) {                         // collapsed range at a line edge: measure a neighbour char
      const a = Math.max(0, Math.min(pos, len - 1));
      r.setStart(node, a); r.setEnd(node, a + 1);
      const rr = r.getBoundingClientRect();
      rect = { left: pos > a ? rr.right : rr.left, top: rr.top, height: rr.height };
    }
    return rect || node.parentElement.getBoundingClientRect();
  }
  draw() {
    if (!this.cur) return;
    const base = this.root.getBoundingClientRect();
    const r = this.rectAt(this.cur.node, this.pos);
    this.caret.style.transform = `translate(${r.left - base.left}px, ${r.top - base.top}px)`;
    this.caret.style.height = `${r.height}px`;
  }
  select(a, b) {
    this.sel.innerHTML = "";
    if (a === b) return;
    const base = this.root.getBoundingClientRect();
    const r = document.createRange();
    r.setStart(this.cur.node, a); r.setEnd(this.cur.node, b);
    for (const q of r.getClientRects()) {
      const s = document.createElement("i");
      Object.assign(s.style, { left: `${q.left - base.left}px`, top: `${q.top - base.top}px`, width: `${q.width}px`, height: `${q.height}px` });
      this.sel.append(s);
    }
  }
  busy(on) { this.caret.classList.toggle("typing", on); }

  // ---- primitive actions (animated) --------------------------------------------
  get data() { return this.cur.node.data; }
  set data(v) { this.cur.node.data = v; }
  key() { return rand(70, 190) / this.pace + (Math.random() < 0.08 ? rand(250, 700) : 0); }

  async go(entry, pos) {
    if (entry !== this.cur) { this.cur = entry; this.pos = 0; this.draw(); await sleep(rand(300, 700)); }
    // walk there word by word, like ctrl+arrow
    const stops = [0, ...words(this.data).flatMap((w) => [w.s, w.e]), this.data.length];
    let guard = 0;
    while (this.pos !== pos && guard++ < 400) {
      const dir = pos > this.pos ? 1 : -1;
      const next = dir > 0 ? stops.find((s) => s > this.pos && s <= pos) ?? pos : [...stops].reverse().find((s) => s < this.pos && s >= pos) ?? pos;
      this.pos = next; this.draw();
      await sleep(rand(45, 110) / this.pace);
    }
    this.pos = pos; this.draw();
    await sleep(rand(150, 450));
  }
  async backspace(n) {
    for (let gone = 0; gone < n && this.pos > 0;) {
      const k = /[\udc00-\udfff]/.test(this.data[this.pos - 1]) && this.pos > 1 ? 2 : 1;   // whole code points
      this.data = this.data.slice(0, this.pos - k) + this.data.slice(this.pos);
      this.pos -= k; gone += k; this.draw();
      await sleep(this.key() * (styled(this.data) ? 0.4 : 0.6));
    }
  }
  async type(text, sloppy = true) {
    for (const ch of text) {
      if (sloppy && /[a-z]/i.test(ch) && Math.random() < 0.05 && NEAR[ch.toLowerCase()]) {
        await this.insert(pick(NEAR[ch.toLowerCase()]));
        await sleep(rand(200, 500));
        await this.backspace(1);
      }
      await this.insert(ch);
    }
  }
  async insert(ch) {
    this.data = this.data.slice(0, this.pos) + ch + this.data.slice(this.pos);
    this.pos += ch.length; this.draw();
    await sleep(this.key());
  }
  async cut(a, b) {
    await this.go(this.cur, b);
    this.select(a, b); await sleep(rand(450, 900));
    this.data = this.data.slice(0, a) + this.data.slice(b);
    this.select(0, 0); this.pos = a; this.draw();
    await sleep(rand(200, 400));
  }
  async paste(text) {
    const a = this.pos;
    this.data = this.data.slice(0, a) + text + this.data.slice(a);
    this.pos = a + text.length; this.select(a, this.pos); this.draw();
    await sleep(rand(500, 900));
    this.select(0, 0);
  }

  // replace data[a,b) step by step: frames is a list of strings for that range, selection follows it
  async morph(a, b, frames, delay) {
    let end = b;
    for (const f of frames) {
      this.data = this.data.slice(0, a) + f + this.data.slice(end);
      end = a + f.length;
      this.select(a, end);
      await sleep(delay());
    }
    this.pos = end; this.draw();
    await sleep(rand(500, 1100));
    this.select(0, 0);
    return end;
  }

  // the FORMAT menu: select some words and re-set them in a Unicode "font"
  async restyle(entry, ws) {
    const i = Math.floor(Math.random() * ws.length);
    const n = Math.min(ws.length - i, this.goals ? pick([1, 2, 2, 3, 4, 9]) : pick([1, 1, 2, 3]));
    const run = ws.slice(i, i + n);
    if (run.some((w) => styled(w.w))) return false;
    const a = run[0].s, b = run.at(-1).e, text = this.data.slice(a, b);
    await this.go(entry, b);
    this.select(a, b);
    await sleep(rand(700, 1500));                                       // …hovering over the menu
    const chars = [...text];
    const kind = pick(["flip", "flip", "mirror", "zalgo", "zalgo", "font", "font", "font", "font", "font", "font"]);
    if (kind === "flip") {                                              // upside down, in one go
      await this.morph(a, b, [flip(text)], () => rand(900, 1500));
    } else if (kind === "mirror") {                                     // backwards, letter by letter
      const frames = chars.map((_, k) => [...chars.slice(0, chars.length - k - 1), ...chars.slice(chars.length - k - 1).reverse()].join(""));
      await this.morph(a, b, frames, () => rand(40, 90));
    } else if (kind === "zalgo") {                                      // it starts leaking
      const z = chars.map((c) => c);
      const frames = [];
      for (let lvl = 1; lvl <= 4; lvl++) {
        for (let k = 0; k < z.length; k++) if (/\S/.test(chars[k]) && Math.random() < 0.6) z[k] += pick(ZALGO);
        frames.push(z.join(""));
      }
      await this.morph(a, b, frames, () => rand(220, 420));
    } else {                                                            // a new font, sweeping across
      const f = FONTS[pick(Object.keys(FONTS))];
      const frames = chars.map((_, k) => chars.map((c, j) => (j <= k ? f(c) : c)).join(""));
      await this.morph(a, b, frames, () => rand(35, 80));
    }
    return true;
  }

  // "clear formatting": undo a restyle in place if that gets the goal back
  async unstyle(entry, p, wrong, want) {
    const back = [unstyle(wrong), unflip(wrong), [...wrong].reverse().join("")].find((t) => t === want);
    if (!back) return false;
    await this.go(entry, p + wrong.length);
    this.select(p, p + wrong.length);
    await sleep(rand(600, 1200));
    if (back === unstyle(wrong) && !/[\u0300-\u036f]/.test(wrong)) {
      const cs = [...wrong], ws = [...want];
      await this.morph(p, p + wrong.length, cs.map((_, k) => [...ws.slice(0, k + 1), ...cs.slice(k + 1)].join("")), () => rand(35, 80));
    } else await this.morph(p, p + wrong.length, [want], () => rand(400, 800));
    return true;
  }

  // ---- edits ----------------------------------------------------------------------
  async repair(entry) {
    this.cur = entry;
    const cur = this.data, goal = entry.goal;
    let p = 0;
    while (p < cur.length && p < goal.length && cur[p] === goal[p]) p++;
    let s = 0;
    while (s < cur.length - p && s < goal.length - p && cur[cur.length - 1 - s] === goal[goal.length - 1 - s]) s++;
    // never split a surrogate pair or strand combining marks: widen the window to whole characters
    while (p > 0 && /[\udc00-\udfff\u0300-\u036f\u0489]/.test(cur[p])) p--;
    while (s > 0 && /[\udc00-\udfff\u0300-\u036f\u0489]/.test(cur[cur.length - s])) s--;
    const wrong = cur.slice(p, cur.length - s), want = goal.slice(p, goal.length - s);
    if (styled(wrong) && Math.random() < 0.6 && await this.unstyle(entry, p, wrong, want)) return;
    await this.go(entry, cur.length - s);
    if (wrong.length > 8 && Math.random() < 0.5) await this.cut(p, p + wrong.length);
    else await this.backspace(wrong.length);
    if (want.length > 14 && !this.goals && Math.random() < 0.5) await this.paste(want);
    else await this.type(want, want.length > 3);
  }

  async mutate(entry) {
    this.cur = entry;
    const all = words(this.data).filter((w) => w.w.length > 1);
    if (!all.length) return;
    if (Math.random() < (this.goals ? 0.45 : 0.35) && await this.restyle(entry, all)) return;
    const ws = all.filter((w) => !styled(w.w));                // typos only on plain words
    if (!ws.length) return;
    const w = pick(ws), r = Math.random();
    if (r < 0.45) {                                         // typo inside a word
      const t = typo(w.w);
      let i = 0;
      while (i < t.length && t[i] === w.w[i]) i++;
      await this.go(entry, w.e);
      await this.backspace(w.e - (w.s + i));
      await this.type(t.slice(i), false);
    } else if (r < 0.65) {                                  // delete a word (and its space)
      const end = this.data[w.e] === " " ? w.e + 1 : w.e;
      if (Math.random() < 0.5) await this.cut(w.s, end);
      else { await this.go(entry, end); await this.backspace(end - w.s); }
    } else if (r < 0.85) {                                  // insert a word the chain suggests
      await this.go(entry, w.e);
      await this.type(` ${this.mc.after(w.w).toLowerCase()}`);
    } else {                                                // overwrite a word with a likelier one
      const prev = ws[ws.indexOf(w) - 1]?.w || this.mc.any();
      await this.cut(w.s, w.e);
      await this.type(this.mc.after(prev).toLowerCase());
    }
  }

  async step() {
    if (this.goals) {
      const n = this.nodes[0];
      if (n.node.data === n.goal && performance.now() - this.heldSince > rand(6000, 11000)) {
        this.goalIndex = (this.goalIndex + 1) % this.goals.length;
        n.goal = this.goals[this.goalIndex];
      }
    }
    const dirty = this.nodes.filter((n) => n.node.data !== n.goal);
    const repairOdds = this.goals ? 0.68 : Math.min(0.9, 0.12 + 0.3 * dirty.length);
    this.busy(true);
    if (dirty.length && Math.random() < repairOdds) {
      await this.repair(pick(dirty));
      if (this.goals && this.nodes[0].node.data === this.nodes[0].goal) this.heldSince = performance.now();
    } else {
      const weighted = this.nodes.flatMap((n) => Array(Math.ceil(n.node.data.length / 60)).fill(n));
      await this.mutate(pick(weighted));
    }
    this.busy(false);
  }

  async run() {
    await sleep(rand(1200, 2500));
    for (;;) {
      if (document.hidden) { await sleep(1000); continue; }
      try { await this.step(); } catch {}
      await sleep(rand(1400, 4200) / this.pace);
    }
  }
}

// Runs for everyone (it is slow and small); with reduced motion the caret just doesn't blink.
for (const el of document.querySelectorAll("[data-ghost], [data-ghost-goals]")) {
  let goals = null;
  try { goals = el.dataset.ghostGoals ? JSON.parse(el.dataset.ghostGoals) : null; } catch {}
  new Ghost(el, { goals, pace: goals ? 1.3 : 1 });
}
