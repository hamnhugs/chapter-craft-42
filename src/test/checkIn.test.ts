import { describe, expect, it } from "vitest";
import { checkInReply, isCheckIn } from "@/lib/checkIn";

describe("a check-in is answered on the spot", () => {
  it("knows a check-in said on its own", () => {
    for (const s of ["I think, sorry, I think I lost you", "Are you there?", "hello?", "Can you hear me", "you still there", "did I lose you"]) {
      expect(isCheckIn(s)).toBe(true);
    }
  });
  it("leaves anything more to the model", () => {
    for (const s of ["are you there, what happens in chapter two", "I lost you at the part about the miller", "hello, read me the next page", "what is there"]) {
      expect(isCheckIn(s)).toBe(false);
    }
  });
  it("answers briefly, and not the same way twice running", () => {
    const a = checkInReply(), b = checkInReply();
    expect(a).not.toBe(b);
    expect(a.split(" ").length).toBeLessThan(8);
  });
});
