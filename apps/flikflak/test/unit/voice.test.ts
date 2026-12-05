import { describe, expect, it } from "vitest";
import { commandsIn } from "../../src/capture/voice";

describe("voice commands", () => {
  it("finds command words in Danish and English, in order", () => {
    expect(commandsIn("FRAME")).toEqual(["shoot"]);
    expect(commandsIn("billede")).toEqual(["shoot"]);
    expect(commandsIn("okay frame frame")).toEqual(["shoot", "shoot"]);
    expect(commandsIn("Fortryd! og så afspil")).toEqual(["undo", "play"]);
    expect(commandsIn("Slet det, stop")).toEqual(["delete", "stop"]);
  });
  it("ignores words that only contain a command", () => {
    expect(commandsIn("billeder framed stoppe snapshot")).toEqual([]);
    expect(commandsIn("")).toEqual([]);
  });
});
