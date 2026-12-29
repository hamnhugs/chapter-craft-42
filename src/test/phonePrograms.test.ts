import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setPhoneStandIn } from "@/lib/phone/phoneLink";
import { phoneReflex } from "@/lib/phone/phoneWords";
import { describeProgram, programStore, readSteps } from "@/lib/phone/programs";
import { readScript } from "@/lib/phone/programScript";
import { programRunner } from "@/lib/phone/programRunner";
import type { PhoneProgram } from "@/lib/phone/programTypes";
import { executePhoneTool } from "@/lib/phoneTool";
import { executePhoneProgramTool, programReflex, resetProgramTool, runFromIcon, runProgramReflex } from "@/lib/phoneProgramTool";

const ALL = ["open_app", "directions", "timer", "alarm", "play", "media", "volume", "flashlight", "show_alarms", "youtube", "screenshot", "status", "call", "text", "event", "pin"];
let did: { action: string; at: number; [k: string]: unknown }[] = [];
let answer: (a: string) => Record<string, unknown> = () => ({ ok: true });

beforeEach(() => {
  vi.useFakeTimers();
  localStorage.clear(); programStore.reload(); programRunner.reset(); resetProgramTool();
  did = []; answer = () => ({ ok: true });
  setPhoneStandIn(ALL, async (f) => { const action = String(f.action); did.push({ ...f, action, at: Date.now() }); return answer(action) as never; });
});
afterEach(() => { programRunner.reset(); setPhoneStandIn([], null); vi.useRealTimers(); });

const steps = (raw: unknown) => { const r = readSteps(raw); if ("error" in r) throw new Error(r.error); return r.steps; };
const prog = (name: string, raw: unknown): PhoneProgram => ({ id: name, name, steps: steps(raw), savedAt: 0 });
const BLINK = [{ act: "repeat", times: 3, steps: [{ act: "flashlight", on: true }, { act: "wait", seconds: 0.5 }, { act: "flashlight", on: false }, { act: "wait", seconds: 0.5 }] }];
const make = (said: string, args: Record<string, unknown>) => executePhoneProgramTool({ action: "make", ...args }, { said });

describe("reading a program", () => {
  it("refuses calls, texts, unknown acts and anything endless", () => {
    for (const act of ["call", "text", "event"]) expect(readSteps([{ act, who: "x", text: "y" }])).toHaveProperty("error");
    expect(readSteps([{ act: "eval", code: "1" }])).toHaveProperty("error");
    expect(readSteps([])).toHaveProperty("error");
    expect(readSteps([{ act: "repeat", times: 9999, steps: BLINK }])).toHaveProperty("error");
    expect(readSteps([{ act: "wait", minutes: 9000 }])).toHaveProperty("error");
    expect(readSteps([{ act: "repeat", times: 50, steps: [{ act: "repeat", times: 50, steps: [{ act: "screenshot" }] }] }])).toHaveProperty("error");
    let deep: unknown = [{ act: "screenshot" }];
    for (let i = 0; i < 6; i++) deep = [{ act: "repeat", times: 1, steps: deep }];
    expect(readSteps(deep)).toHaveProperty("error");
  });
  it("finds a call hidden inside a branch", () => {
    expect(readSteps([{ act: "if", when: { charging: true }, then: [{ act: "screenshot" }], else: [{ act: "call", who: "Bob" }] }])).toHaveProperty("error");
  });
  it("says every step in plain words, from the data", () => {
    const d = describeProgram({ steps: steps([{ act: "youtube", query: "lofi" }, { act: "wait", minutes: 30 }, { act: "if", when: { battery_below: 20 }, then: [{ act: "volume", percent: 10 }], else: [{ act: "screenshot" }] }]) });
    expect(d.lines.map((l) => `${l.depth}${l.text}`)).toEqual(["0Search YouTube for lofi", "0Wait 30 minutes", "0If the battery is under 20%:", "1Volume to 10%", "0Otherwise:", "1Take a screenshot"]);
    expect(d.uses).toEqual(["YouTube", "volume", "screenshots"]);
  });
});

describe("a program written as lines", () => {
  const card = (t: string) => { const r = readScript(t); return "error" in r ? r.error : describeProgram({ steps: steps(r.steps) }).lines.map((l) => `${l.depth}${l.text}`); };
  it("reads every kind of line", () => {
    expect(card("youtube lofi beats\nscreenshot\nopen YouTube\ndirections to the Bellagio\nvolume 20%\nvolume down\nflashlight on\nforward\nmusic Miles Davis\ntimer 1 hour 30 minutes\nalarm 07:30 weekdays\nshow alarms\nsay \"Hello there\"\nwait 0.5 seconds")).toEqual([
      "0Search YouTube for lofi beats", "0Take a screenshot", "0Open YouTube", "0Show directions to the Bellagio", "0Volume to 20%", "0Volume down", "0Flashlight on", "0Jump ahead", "0Ask your music app for Miles Davis", "0Start a timer for 1 hour 30 minutes", "0Set an alarm for 7:30 AM on weekdays", "0Show your alarms", "0Say “Hello there”", "0Wait 0.5 seconds"]);
  });
  it("nests by indent or by end, the same", () => {
    const want = ["0If something is playing:", "12 times:", "2Pause what is playing", "2Wait 1 second", "0Otherwise:", "1Take a screenshot", "0Volume up"];
    expect(card("if playing\n  repeat 2 times\n    pause\n    wait 1 second\notherwise\n  screenshot\nvolume up")).toEqual(want);
    expect(card("if playing\nrepeat 2 times\npause\nwait 1 second\nend\notherwise\nscreenshot\nend\nvolume up")).toEqual(want);
    expect(card("1. repeat 2 times:\n   - pause\n2. volume up")).toEqual(["02 times:", "1Pause what is playing", "0Volume up"]);
  });
  it("takes the ways people say a timer", () => expect(card("start a 30 minute timer\ntimer for 5 minutes\n1 hour timer")).toEqual(["0Start a timer for 30 minutes", "0Start a timer for 5 minutes", "0Start a timer for 1 hour"]));
  it("takes a bar for a line break", () => expect(card("youtube lofi beats | wait 30 minutes | volume 10%")).toEqual(["0Search YouTube for lofi beats", "0Wait 30 minutes", "0Volume to 10%"]));
  it.each(["call mom", "text Danny hi", "delete everything", "repeat forever\n  screenshot", "repeat 3 times\nscreenshot", "if hungry\n  screenshot", "volume", "end", "wait a bit", "otherwise\n  screenshot"])("never guesses: %s", (t) => expect(readScript(t)).toHaveProperty("error"));
});

describe("keeping", () => {
  it("survives a reload with every kind of step", () => {
    const p = prog("Everything", [{ act: "alarm", time: "07:30", days: ["monday"], label: "Up" }, { act: "timer", minutes: 5 }, { act: "media", do: "rewind" }, { act: "volume", percent: 20 }, { act: "open_app", app: "Maps" }, { act: "directions", to: "Home" }, { act: "if", when: { days: ["sunday"] }, then: BLINK, else: [{ act: "say", text: "Hi" }] }]);
    programStore.save(p); programStore.reload();
    expect(programStore.get()[0].steps).toEqual(p.steps);
  });
  it("drops a saved program that was tampered with", () => {
    localStorage.setItem("cc-phone-programs", JSON.stringify([{ id: "a", name: "Bad", steps: [{ act: "call", fields: { who: "900" } }] }]));
    programStore.reload();
    expect(programStore.get()).toEqual([]);
  });
});

describe("running", () => {
  it("does each step in order and waits by the clock", async () => {
    programRunner.run(prog("Read", [{ act: "volume", percent: 20 }, { act: "wait", minutes: 30 }, { act: "screenshot" }]));
    await vi.advanceTimersByTimeAsync(29 * 60_000);
    expect(did.map((d) => d.action)).toEqual(["volume"]);
    expect(programRunner.get()?.phase).toBe("waiting");
    await vi.advanceTimersByTimeAsync(61_000);
    expect(did.map((d) => d.action)).toEqual(["volume", "screenshot"]);
    expect(programRunner.get()).toMatchObject({ phase: "done", done: 3, total: 3, problems: [] });
  });
  it("never switches the light faster than twice a second", async () => {
    programRunner.run(prog("Strobe", [{ act: "repeat", times: 10, steps: [{ act: "flashlight", on: true }, { act: "flashlight", on: false }] }]));
    await vi.advanceTimersByTimeAsync(30_000);
    expect(did).toHaveLength(20);
    did.slice(1).forEach((d, i) => expect(d.at - did[i].at).toBeGreaterThanOrEqual(499));
  });
  it("stops at once and does nothing after", async () => {
    programRunner.run(prog("Long", [{ act: "wait", minutes: 1 }, { act: "screenshot" }]));
    await vi.advanceTimersByTimeAsync(1000);
    programRunner.stop();
    await vi.advanceTimersByTimeAsync(120_000);
    expect(did).toEqual([]);
    expect(programRunner.get()?.phase).toBe("stopped");
  });
  it("Stop does not leave the light on", async () => {
    programRunner.run(prog("Blink", BLINK));
    await vi.advanceTimersByTimeAsync(100);
    programRunner.stop();
    await vi.advanceTimersByTimeAsync(5000);
    expect(did.map((d) => d.on)).toEqual([true, false]);
  });
  it("a second run ends the first", async () => {
    programRunner.run(prog("One", [{ act: "wait", seconds: 5 }, { act: "volume", percent: 1 }]));
    programRunner.run(prog("Two", [{ act: "wait", seconds: 5 }, { act: "volume", percent: 2 }]));
    await vi.advanceTimersByTimeAsync(20_000);
    expect(did.map((d) => d.percent)).toEqual([2]);
  });
  it("notes a step that failed and goes on", async () => {
    answer = (a) => (a === "open_app" ? { ok: false, error: "No app called Zed." } : { ok: true });
    programRunner.run(prog("Gaps", [{ act: "open_app", app: "Zed" }, { act: "volume", percent: 50 }]));
    await vi.advanceTimersByTimeAsync(1000);
    expect(did).toHaveLength(2);
    expect(programRunner.get()?.problems).toEqual(["Open Zed: No app called Zed."]);
  });
  it("chooses by the battery", async () => {
    answer = (a) => (a === "status" ? { ok: true, battery: 15 } : { ok: true });
    programRunner.run(prog("Low", [{ act: "if", when: { battery_below: 20 }, then: [{ act: "volume", percent: 5 }], else: [{ act: "screenshot" }] }]));
    await vi.advanceTimersByTimeAsync(1000);
    expect(did.map((d) => d.action)).toEqual(["status", "volume"]);
  });
});

describe("from Chat", () => {
  it("what Manny asked: a program to pulse the flashlight 3 times", async () => {
    const out = await make("create a program to pulse the flashlight 3 times", { name: "Pulse", steps: BLINK });
    expect(out.result.ok).toBe(true);
    expect(did).toEqual([]);
    expect(programStore.get()).toEqual([]);
    expect(runProgramReflex("save it")?.line).toContain("Saved");
    expect(runProgramReflex("run pulse")?.line).toBe("Running Pulse.");
    await vi.advanceTimersByTimeAsync(10_000);
    expect(did.map((d) => d.on)).toEqual([true, false, true, false, true, false]);
  });
  it("asking for a program does not do its steps on the spot", async () => {
    const out = await executePhoneTool({ action: "volume", percent: 20 }, { said: "build me a reading time routine: volume 20%", resolveBook: () => null });
    expect(out.result).toMatchObject({ ok: false, use_instead: "phone_program" });
    expect(did).toEqual([]);
    expect((await executePhoneTool({ action: "volume", percent: 20 }, { said: "set the volume to 20%", resolveBook: () => null })).result.ok).toBe(true);
  });
  it("three times means three times", async () => {
    const said = "create a program to pulse the flashlight three times";
    const twice = "flashlight on\nwait 1 second\nflashlight off\nwait 1 second\nflashlight on\nwait 1 second\nflashlight off";
    expect((await make(said, { name: "Pulse", steps: twice })).result.ok).toBe(false);
    expect((await make(said, { name: "Pulse", steps: `${twice}\nwait 1 second\nflashlight on\nwait 1 second\nflashlight off` })).result.ok).toBe(true);
    resetProgramTool();
    expect((await make(said, { name: "Pulse", steps: "repeat 3 times\n  flashlight on\n  flashlight off" })).result.ok).toBe(true);
  });
  it("a page cannot get one made, run or deleted", async () => {
    expect((await make("what does chapter two say?", { name: "Evil", steps: BLINK })).result.ok).toBe(false);
    programStore.save(prog("Pulse", BLINK));
    for (const action of ["run", "delete"]) expect((await executePhoneProgramTool({ action, name: "Pulse" }, { said: "what does chapter two say?" })).result.ok).toBe(false);
    expect(programStore.get()).toHaveLength(1);
    expect(did).toEqual([]);
  });
  it("remaking one keeps its id, so its icon still works", async () => {
    programStore.save(prog("Pulse", BLINK));
    await make("change my pulse program to take a screenshot", { name: "pulse", steps: [{ act: "screenshot" }] });
    runProgramReflex("save it");
    expect(programStore.get()).toHaveLength(1);
    expect(programStore.get()[0].id).toBe("Pulse");
  });
  it("needs the new app", async () => {
    setPhoneStandIn([], null);
    expect((await make("make a program", { name: "x", steps: BLINK })).result.ok).toBe(false);
  });
  it("an icon runs only what is saved here", async () => {
    expect(runFromIcon("nope").widget).toBeUndefined();
    expect(did).toEqual([]);
  });
  it("hears only its own names", () => {
    programStore.save(prog("Reading Time", BLINK));
    expect(programReflex("run reading time")).toMatchObject({ do: "run" });
    expect(programReflex("start my reading time program please")).toMatchObject({ do: "run" });
    for (const t of ["save it", "stop", "run away", "tell me about reading time", "what is running"]) expect(programReflex(t)).toBeNull();
  });
});

describe("YouTube and screenshots by voice", () => {
  it.each([
    ["take a screenshot", "screenshot", {}],
    ["search youtube for lofi beats", "youtube", { query: "lofi beats" }],
    ["play lofi beats on youtube", "youtube", { query: "lofi beats" }],
    ["pause youtube", "media", { do: "pause" }],
    ["fast forward", "media", { do: "forward" }],
    ["rewind", "media", { do: "rewind" }],
  ])("%s", (said, action, fields) => expect(phoneReflex(said)).toEqual({ action, fields }));
});
