// Read a page aloud with the Web Speech API. Best effort: some systems need the network for voices.
import type { Block, Page } from "./types";

export const speechSupported = () => typeof speechSynthesis !== "undefined";

export function voicesFor(lang: string): SpeechSynthesisVoice[] {
  if (!speechSupported()) return [];
  const base = lang.toLowerCase().split("-")[0];
  return speechSynthesis.getVoices().filter((v) => v.lang.toLowerCase().replace("_", "-").split("-")[0] === base);
}

export function onVoicesChanged(f: () => void) {
  if (!speechSupported()) return () => {};
  speechSynthesis.addEventListener("voiceschanged", f);
  return () => speechSynthesis.removeEventListener("voiceschanged", f);
}

export function pageText(page: Page, blocks: Block[]) {
  if (page.narration?.trim()) return page.narration.trim();
  return blocks.filter((b) => b.pageId === page.id && b.contentJson.text?.trim())
    .sort((a, b) => a.y - b.y || a.x - b.x).map((b) => b.contentJson.text!.trim()).join(". ");
}

export function speak(text: string, lang: string, voiceName?: string | null, onEnd?: () => void) {
  if (!speechSupported() || !text) { onEnd?.(); return; }
  speechSynthesis.cancel();
  const u = new SpeechSynthesisUtterance(text);
  u.lang = lang;
  const v = voicesFor(lang).find((x) => x.name === voiceName) || voicesFor(lang)[0];
  if (v) u.voice = v;
  u.rate = 0.95;
  u.onend = () => onEnd?.();
  u.onerror = () => onEnd?.();
  speechSynthesis.speak(u);
}

export const stopSpeaking = () => { if (speechSupported()) speechSynthesis.cancel(); };
