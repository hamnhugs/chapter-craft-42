import { describe, it, expect } from "vitest";

import { isStopHandsFreeCommand } from "@/lib/handsFreeStop";

describe("spoken commands that end hands-free on the spot", () => {
  it.each([
    "stop hands free",
    "Stop hands-free mode.",
    "Please stop the hands free mode",
    "Hey, can you end hands-free mode now?",
    "okay turn off hands free",
    "turn hands-free off please",
    "exit voice mode",
    "end voice chat",
    "stop listening",
    "Stop listening to me, thanks.",
    "hands free off",
    "turn off the mic",
    "could you just stop handsfree for now",
    "I need to stop hands free",
    "pause hands-free",
    "stop hand free mode",
  ])("ends on %j", (said) => {
    expect(isStopHandsFreeCommand(said)).toBe(true);
  });

  it.each([
    "",
    "stop",
    "how do I stop hands free mode from timing out",
    "what does hands free mode do",
    "stop reading that chapter",
    "the author says we should stop listening to critics",
    "tell me about the chapter on voice",
    "turn off the lights in the story",
    "please",
    "I was listening to the mode of the piece",
  ])("leaves %j for the model", (said) => {
    expect(isStopHandsFreeCommand(said)).toBe(false);
  });
});
