// Pairing codes: three short words a child can read out loud ("kat - raket - sol"). Word n means the same in
// every language, so a Danish director and an English camera agree on the code. 64 words → 262,144 codes;
// a code lives 10 minutes, and only while the director has the pairing card open.
const PAIRS: [string, string][] = [
  ["kat", "cat"], ["hund", "dog"], ["mus", "mouse"], ["fisk", "fish"], ["ko", "cow"], ["gris", "pig"], ["and", "duck"], ["ugle", "owl"],
  ["hest", "horse"], ["tudse", "toad"], ["ged", "goat"], ["lam", "lamb"], ["hval", "whale"], ["haj", "shark"], ["krabbe", "crab"], ["snegl", "snail"],
  ["myre", "ant"], ["bi", "bee"], ["orm", "worm"], ["tiger", "tiger"], ["abe", "monkey"], ["giraf", "giraffe"], ["pingvin", "penguin"], ["kanin", "rabbit"],
  ["panda", "panda"], ["slange", "snake"], ["lama", "llama"], ["odder", "otter"], ["hare", "hare"], ["ravn", "raven"], ["due", "dove"], ["kylling", "chick"],
  ["bil", "car"], ["bus", "bus"], ["tog", "train"], ["raket", "rocket"], ["drage", "dragon"], ["pirat", "pirate"], ["robot", "robot"], ["trold", "troll"],
  ["heks", "witch"], ["prins", "prince"], ["konge", "king"], ["ridder", "knight"], ["nisse", "elf"], ["kage", "cake"], ["slik", "candy"], ["pizza", "pizza"],
  ["banan", "banana"], ["citron", "lemon"], ["suppe", "soup"], ["ost", "cheese"], ["saft", "juice"], ["sol", "sun"], ["stjerne", "star"], ["sky", "cloud"],
  ["regn", "rain"], ["sne", "snow"], ["blomst", "flower"], ["skov", "forest"], ["bjerg", "mountain"], ["strand", "beach"], ["hav", "sea"], ["bold", "ball"],
];
export const WORDS = { da: PAIRS.map((p) => p[0]), en: PAIRS.map((p) => p[1]) };
const lookup = new Map<string, number>();
PAIRS.forEach(([da, en], i) => { lookup.set(da, i); lookup.set(en, i); });

/** a new code: three different words */
export function newCode(rand: () => number = Math.random): number[] {
  const out: number[] = [];
  while (out.length < 3) { const n = Math.floor(rand() * PAIRS.length); if (!out.includes(n)) out.push(n); }
  return out;
}
export const codeWords = (code: number[], lang: "da" | "en") => code.map((n) => WORDS[lang][n]);
/** what was typed or said, back to the code; null if it is not three known words */
export function parseCode(text: string): number[] | null {
  const words = text.toLowerCase().replace(/æ/g, "ae").replace(/ø/g, "o").replace(/å/g, "aa").split(/[^a-z]+/).filter(Boolean);
  if (words.length !== 3) return null;
  const out = words.map((w) => lookup.get(w));
  return out.every((n) => n !== undefined) ? (out as number[]) : null;
}
/** the CORVAX topic a director listens on while a code is open */
export const pairTopic = (code: number[]) => `flikflak/pair/${code.join(".")}`;
