import { describe, expect, it } from "vitest";
import { equilibriumVoiceCode } from "@/lib/inworldTts";

// Equilibrium reads this code in src/coach/inworld.ts (parseVoiceLink): eqvoice1. + base64url JSON.
const read = (code: string) => {
  expect(code.startsWith("eqvoice1.")).toBe(true);
  const b = code.slice(9).replace(/-/g, "+").replace(/_/g, "/");
  expect(b).not.toMatch(/[=+/]$/);
  const bin = atob(b + "===".slice((b.length + 3) % 4));
  return JSON.parse(new TextDecoder().decode(Uint8Array.from(bin, (c) => c.charCodeAt(0))));
};

describe("equilibriumVoiceCode", () => {
  it("carries the key, voice and style in the shape Equilibrium reads", () => {
    expect(
      read(
        equilibriumVoiceCode({
          key: " aWQ6c2VjcmV0 ",
          voice: "Dennis",
          model: "inworld-tts-2",
          delivery: "CREATIVE",
          direction: "speak warmly — like a friend",
        }),
      ),
    ).toEqual({ k: "aWQ6c2VjcmV0", v: "Dennis", m: "inworld-tts-2", d: "CREATIVE", r: "speak warmly — like a friend" });
  });
  it("leaves out what is not set", () => {
    expect(read(equilibriumVoiceCode({ key: "abc", voice: "Ashley", model: "", direction: "" }))).toEqual({
      k: "abc",
      v: "Ashley",
    });
  });
});
