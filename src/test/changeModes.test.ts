import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("@/integrations/supabase/client", () => ({ supabase: { from: () => ({}) } }));

import { parseModeCommand } from "@/lib/modeCommands";
import { registerModes, type ModeState } from "@/lib/modesTool";
import { CHAT_TOOL_DEFINITIONS, executeChatTool } from "@/lib/chatTools";
import { voicePrefs } from "@/lib/voicePrefs";

describe("mode commands obeyed without a model", () => {
  it.each([
    "hands free mode", "Switch to hands-free mode", "go hands free", "can you turn on hands free please", "activate hands free mode",
    "turn hands-free on", "Okay, put me in hands free mode.", "let's go hands free", "hands free on", "start voice mode", "switch back to hands free",
  ])("on: %s", (t) => expect(parseModeCommand(t, false)).toEqual({ handsFree: true }));

  it.each(["hands free mode off", "stop hands free", "turn off hands-free mode please", "switch out of hands free mode", "get out of hands free"])(
    "off: %s", (t) => { for (const on of [true, false]) expect(parseModeCommand(t, on)).toEqual({ handsFree: false }); });

  it("changes how long it waits", () => {
    expect(parseModeCommand("switch to quick mode", true)).toEqual({ patience: "quick" });
    expect(parseModeCommand("patient mode please", true)).toEqual({ patience: "patient" });
    expect(parseModeCommand("normal pauses", true)).toEqual({ patience: "normal" });
  });

  it.each([
    "what is hands free mode", "how do I turn on hands free mode", "is hands free on", "explain hands free driving laws", "go", "switch to chapter two",
    "open the book about hands free mode", "switch to normal mode", "be patient with me", "quick question", "",
  ])("is a message for the model: %s", (t) => expect(parseModeCommand(t, true)).toBeNull());

  it("with nothing to end, 'end the conversation' is a message too", () => {
    expect(parseModeCommand("end the conversation", false)).toBeNull();
    expect(parseModeCommand("stop listening", true)).toEqual({ handsFree: false });
  });
});

describe("change_modes", () => {
  let state: ModeState;
  const start = vi.fn(async () => "open" as "open" | "refused" | "waiting" | "unsupported");
  const stop = vi.fn();
  beforeEach(() => {
    state = { hands_free: false, read_aloud: false, deep_research: false, off_the_record: false, when_i_pause: "patient", interrupt_by_talking: false, pocket_screen: true, talk_while_working: true, hands_free_speed: 1, reading_speed: 1, reply_sentences: 0, expression: "full", theme: "aurora" };
    start.mockReset(); start.mockResolvedValue("open"); stop.mockReset();
    registerModes({
      read: async () => ({ ...state }),
      apply: async (c) => { if (c.deep_research) { return { deep_research: "it is a Pro feature" }; } Object.assign(state, c); return {}; },
      startHandsFree: start, stopHandsFree: stop,
    });
  });
  const run = async (args: object, deps: Record<string, unknown> = {}) =>
    (await executeChatTool("change_modes", JSON.stringify(args), { permissionsSnapshot: {}, userId: "u1", ...deps } as any)) as any;

  it("is on the roster in place of end_hands_free", () => {
    const names = CHAT_TOOL_DEFINITIONS.map((d: any) => d.function.name);
    expect(names).toContain("change_modes");
    expect(names).not.toContain("end_hands_free");
  });

  it("starts hands-free from a typed chat", async () => {
    const { result, event } = await run({ hands_free: true });
    expect(start).toHaveBeenCalledTimes(1);
    expect(result).toMatchObject({ ok: true, modes: { hands_free: expect.stringMatching(/^on/) } });
    expect(event.summary).toBe("Hands-free is on.");
  });

  it("never says it is on when the browser refused or is still asking", async () => {
    for (const [mic, ok] of [["refused", false], ["unsupported", false], ["waiting", true]] as const) {
      start.mockResolvedValueOnce(mic);
      const { result, event } = await run({ hands_free: true });
      expect(result.ok).toBe(ok);
      expect(result.modes.hands_free).not.toMatch(/^on/);
      expect(result.note).toMatch(/NOT on/);
      expect(event.summary).not.toMatch(/is on\./);
    }
  });

  it("ends a spoken session after the goodbye, and a typed one at once", async () => {
    state.hands_free = true;
    const endHandsFree = vi.fn();
    const spoken = await run({ hands_free: false }, { endHandsFree });
    expect(endHandsFree).toHaveBeenCalledTimes(1);
    expect(stop).not.toHaveBeenCalled();
    expect(spoken.event.summary).toMatch(/stopped listening/i);
    await run({ hands_free: false });
    expect(stop).toHaveBeenCalledTimes(1);
  });

  it("reports what really happened, switch by switch", async () => {
    const { result, event } = await run({ when_i_pause: "quick", hands_free_speed: "1.3", deep_research: true, theme: "pink" });
    expect(state).toMatchObject({ theme: "aurora" });
    expect(result.ok).toBe(false);
    expect(result.not_changed.join()).toMatch(/Theme.*Deep Research.*Pro/);
    expect(event.ok).toBe(false);
    const good = await run({ when_i_pause: "quick", read_aloud: "on" });
    expect(good.result).toMatchObject({ ok: true, modes: { when_i_pause: "quick", read_aloud: true, hands_free: "off" } });
  });

  it("with nothing asked, only reads", async () => {
    const { result, event } = await run({});
    expect(result.modes.when_i_pause).toBe("patient");
    expect(event.summary).toBe("Read the current modes");
  });
});

describe("the hands-free settings", () => {
  it("one copy: told to everyone at once, kept for next time", () => {
    const seen = vi.fn();
    const off = voicePrefs.subscribe(seen);
    voicePrefs.set("company", false);
    voicePrefs.set("company", true);
    off();
    expect(seen).toHaveBeenCalledTimes(2);
    expect(voicePrefs.get().company).toBe(true);
    expect(localStorage.getItem("hands_free_company")).toBe("true");
  });
  it("natural pauses and interrupting are not choices: always on", () => {
    const seen = vi.fn();
    const off = voicePrefs.subscribe(seen);
    voicePrefs.set("patience", "patient");
    voicePrefs.set("bargeIn", false);
    off();
    expect(seen).not.toHaveBeenCalled();
    expect(voicePrefs.get().patience).toBe("quick");
    expect(voicePrefs.get().bargeIn).toBe(true);
  });
});
