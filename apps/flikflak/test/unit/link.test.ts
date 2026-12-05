import { describe, expect, it } from "vitest";
import { codeWords, newCode, pairTopic, parseCode, WORDS } from "../../src/link/words";
import { Assembler, chunk, clockOffset, leadTime, parse, split } from "../../src/link/protocol";

describe("pairing words", () => {
  it("64 words per language, and a word means one number in every language", () => {
    expect(WORDS.da.length).toBe(64);
    expect(WORDS.en.length).toBe(64);
    expect(new Set(WORDS.da).size).toBe(64);
    expect(new Set(WORDS.en).size).toBe(64);
    WORDS.da.forEach((w, i) => { const j = WORDS.en.indexOf(w); expect(j === -1 || j === i).toBe(true); });
    for (const w of [...WORDS.da, ...WORDS.en]) expect(w).toMatch(/^[a-z]{2,8}$/);
  });
  it("a code read in Danish is the same code typed in English, however it is written", () => {
    const code = newCode();
    expect(new Set(code).size).toBe(3);
    expect(parseCode(codeWords(code, "da").join(" "))).toEqual(code);
    expect(parseCode(codeWords(code, "en").join("-").toUpperCase())).toEqual(code);
    expect(parseCode("  Kat, raket   og-sol ")).toBeNull(); // four words
    expect(parseCode("kat raket sol")).toEqual([0, 35, 53]);
    expect(parseCode("cat rocket sun")).toEqual([0, 35, 53]);
    expect(parseCode("kat raket")).toBeNull();
    expect(parseCode("kat raket xyz")).toBeNull();
    expect(pairTopic([0, 35, 53])).toBe("flikflak/pair/0.35.53");
  });
});

describe("pictures in chunks", () => {
  it("come back whole in any order, and only once", () => {
    const pic = new Uint8Array(40000).map((_, i) => (i * 7) & 255);
    const parts = split(pic);
    expect(parts.length).toBe(3);
    expect(parts.every((p) => p.length <= 15000)).toBe(true);
    const asm = new Assembler<string>();
    asm.expect(9, parts.length, pic.length, "f1");
    const bufs = parts.map((p, i) => chunk(9, i, p).slice().buffer);
    expect(asm.add(bufs[2])).toBeNull();
    expect(asm.add(bufs[2])).toBeNull(); // a repeat changes nothing
    expect(asm.add(bufs[0])).toBeNull();
    const done = asm.add(bufs[1])!;
    expect(done.meta).toBe("f1");
    expect(done.bytes).toEqual(pic);
    expect(asm.pending).toBe(0);
    expect(asm.add(bufs[1])).toBeNull(); // nothing open any more
  });
  it("a chunk with no announced transfer or a wrong size is ignored", () => {
    const asm = new Assembler<number>(2);
    expect(asm.add(chunk(1, 0, new Uint8Array(5)).slice().buffer)).toBeNull();
    asm.expect(1, 1, 4, 1);
    expect(asm.add(chunk(1, 0, new Uint8Array(5)).slice().buffer)).toBeNull();
    asm.expect(2, 1, 1, 2); asm.expect(3, 1, 1, 3); // only two open at a time: the oldest goes
    expect(asm.pending).toBe(2);
    expect(() => asm.expect(4, 0, 1, 4)).toThrow();
  });
});

describe("clocks", () => {
  it("the offset comes from the quickest round trip", () => {
    // the camera is 5000 ms ahead; trips take 40 ms or 200 ms
    const s = [{ a: 0, b: 5000 + 100, c: 200 }, { a: 1000, b: 6020, c: 1040 }, { a: 2000, b: 7150, c: 2200 }];
    expect(clockOffset(s)).toEqual({ offset: 5000, rtt: 40 });
    expect(clockOffset([])).toBeNull();
  });
  it("shots are scheduled far enough ahead for the slowest camera", () => {
    expect(leadTime([])).toBe(0);
    expect(leadTime([40, 120])).toBe(140);
    expect(leadTime([5000])).toBe(600);
  });
  it("only messages with a type are read", () => {
    expect(parse('{"t":"ping","a":1}')).toEqual({ t: "ping", a: 1 });
    expect(parse("nope")).toBeNull();
    expect(parse('{"x":1}')).toBeNull();
  });
});
