// Voice commands: say "billede" / "frame" to take a picture, "fortryd" / "undo", "slet" / "delete",
// "afspil" / "play", "stop".
//
// Uses the browser's speech recognition. Where the browser can do it on the device (Chrome's on-device
// recognition, Safari for some languages) that is used and nothing leaves the device. Otherwise the browser
// sends the sound to its speech service (Google or Apple) while listening; the settings say so before it is
// turned on.
export type VoiceCommand = "shoot" | "undo" | "delete" | "play" | "stop";

/** words for each command, in both languages (the recogniser hears in the app's language, but children mix) */
export const WORDS: Record<VoiceCommand, string[]> = {
  shoot: ["frame", "billede", "billed", "klik", "click", "snap", "foto", "photo", "knips", "cheese"],
  undo: ["fortryd", "undo"],
  delete: ["slet", "delete"],
  play: ["afspil", "play", "spil"],
  stop: ["stop", "stands", "pause"],
};

const LOOKUP = new Map<string, VoiceCommand>();
for (const [cmd, ws] of Object.entries(WORDS) as [VoiceCommand, string[]][]) for (const w of ws) LOOKUP.set(w, cmd);

/** the commands in a piece of heard text, in order */
export function commandsIn(text: string): VoiceCommand[] {
  const out: VoiceCommand[] = [];
  for (const w of text.toLowerCase().normalize("NFC").split(/[^\p{L}]+/u)) {
    const c = LOOKUP.get(w);
    if (c) out.push(c);
  }
  return out;
}

export type VoiceStatus = "off" | "starting" | "listening" | "unsupported" | "denied" | "error";
export type Privacy = "device" | "cloud" | "unknown";

const SR: any = (globalThis as any).SpeechRecognition || (globalThis as any).webkitSpeechRecognition;
export const voiceSupported = () => !!SR;

/** can this browser recognise speech on the device? "download" means it can after a one-time download */
export async function onDevice(lang: string): Promise<"yes" | "download" | "no"> {
  if (!SR?.available) return "no";
  try {
    const a = await SR.available({ langs: [lang], processLocally: true });
    return a === "available" ? "yes" : a === "downloadable" || a === "downloading" ? "download" : "no";
  } catch { return "no"; }
}

export class Voice {
  private rec: any = null;
  private on = false;
  private fired = new Map<number, number>(); // result index → commands already acted on
  private last = { cmd: "", at: 0 };
  privacy: Privacy = "unknown";
  onCommand?: (c: VoiceCommand, heard: string) => void;
  onStatus?: (s: VoiceStatus) => void;

  /** start listening. Call from a tap: the microphone prompt and a language download need one. */
  async start(lang: string) {
    if (!SR) { this.onStatus?.("unsupported"); return; }
    this.stop();
    this.on = true;
    this.onStatus?.("starting");
    let local = await onDevice(lang);
    if (local === "download") {
      try { local = (await SR.install({ langs: [lang], processLocally: true })) ? "yes" : "no"; } catch { local = "no"; }
    }
    if (!this.on) return;
    this.privacy = local === "yes" ? "device" : "cloud";
    const rec = new SR();
    rec.lang = lang;
    rec.continuous = true;
    rec.interimResults = true; // act on the word as soon as it is heard, not when the sentence ends
    rec.maxAlternatives = 3;
    if (local === "yes") rec.processLocally = true;
    rec.onresult = (e: any) => this.result(e);
    rec.onerror = (e: any) => {
      if (e.error === "not-allowed" || e.error === "service-not-allowed") { this.on = false; this.onStatus?.("denied"); }
      else if (e.error !== "no-speech" && e.error !== "aborted") this.onStatus?.("error");
    };
    rec.onstart = () => this.onStatus?.("listening");
    // recognisers stop by themselves after a while: keep going until turned off
    rec.onend = () => { this.fired.clear(); if (this.on) setTimeout(() => { if (this.on) try { rec.start(); } catch {} }, 250); else this.onStatus?.("off"); };
    this.rec = rec;
    try { rec.start(); } catch { this.onStatus?.("error"); }
  }

  stop() {
    this.on = false;
    const r = this.rec;
    this.rec = null;
    if (r) { r.onend = null; try { r.abort(); } catch {} }
    this.fired.clear();
    this.onStatus?.("off");
  }

  private result(e: any) {
    for (let i = e.resultIndex; i < e.results.length; i++) {
      const res = e.results[i];
      // the best guess, unless it has no command and an alternative does
      let text = res[0]?.transcript || "";
      let cmds = commandsIn(text);
      for (let k = 1; !cmds.length && k < res.length; k++) { text = res[k].transcript; cmds = commandsIn(text); }
      const done = this.fired.get(i) || 0;
      for (const c of cmds.slice(done)) {
        const now = performance.now();
        // interim and final results repeat the same words; a command fires once per 700 ms at most
        if (c === this.last.cmd && now - this.last.at < 700) continue;
        this.last = { cmd: c, at: now };
        this.onCommand?.(c, text.trim());
      }
      this.fired.set(i, Math.max(done, cmds.length));
      if (res.isFinal) this.fired.set(i, Infinity);
    }
  }
}
