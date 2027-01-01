import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// Two voices in a hands-free turn: when the second one speaks, and what
// happens to words said while the first is still working.
const h = vi.hoisted(() => {
  const h = { recs: [] as any[], spoken: [] as Array<{ text: string; passing: boolean; end: (r?: string) => void }>, reply: null as any, lines: {} as any, heard: [] as number[] };
  class FakeSR { onstart: any; onresult: any; onend: any; aborted = false; start() { h.recs.push(this); this.onstart?.(); } stop() {} abort() { this.aborted = true; } }
  (window as any).SpeechRecognition = FakeSR;
  return h;
});
const sounds: string[] = [];
vi.mock("@/lib/sounds", () => ({ playSound: (k: string) => { sounds.push(k); }, warmSounds: () => {} }));
vi.mock("sonner", () => ({ toast: Object.assign(vi.fn(), { error: vi.fn(), dismiss: vi.fn() }) }));
import { useHandsFree, type HandsFreeController } from "@/hooks/useHandsFree";

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
const Q = "what does the miller say to his brother?";
let root: Root, box: HTMLElement, hf: HandsFreeController, audible = false, working = true;
const send = vi.fn((_t: string) => new Promise<string>((r) => { h.reply = r; }));
const takeBack = vi.fn(() => true), cancel = vi.fn();
const Probe = () => {
  hf = useHandsFree({
    onUtterance: send, takeBack, cancelTurn: cancel, working: () => working, onHeard: (p) => h.heard.push(p), isAudioActive: () => audible,
    company: () => ({ first: async () => "Okay, I'm looking now.", next: async () => "I'm reading the book now.", aside: async () => h.lines.aside }),
    speak: (text, o) => { audible = true; h.spoken.push({ text, passing: !!o?.passing, end: (r = "ended") => { audible = false; o?.onDone?.({ reason: r as any }); } }); },
    stopSpeaking: () => {},
  });
  return null;
};
const tick = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });
const mic = () => h.recs[h.recs.length - 1];
const open = () => !!mic() && !mic().aborted;
const say = (t: string, isFinal = true) => act(async () => { mic().onresult?.({ results: [Object.assign([{ transcript: t, confidence: 0.9 }], { isFinal })] }); });
const endLine = async () => { await act(async () => h.spoken[h.spoken.length - 1].end()); await tick(1200); };
const texts = () => h.spoken.map((s) => s.text);
const sent = () => send.mock.calls.map((c) => c[0]);

beforeEach(async () => {
  vi.useFakeTimers(); sounds.length = 0;
  Object.assign(h, { recs: [], spoken: [], heard: [], lines: {} }); audible = false; working = true;
  send.mockClear(); cancel.mockClear(); takeBack.mockClear().mockReturnValue(true); localStorage.clear();
  box = document.body.appendChild(document.createElement("div")); root = createRoot(box);
  await act(async () => { root.render(<Probe />); });
  await act(async () => hf.start()); await tick(50);
});
afterEach(async () => { await act(async () => root.unmount()); box.remove(); vi.useRealTimers(); });
// Quick pauses are always on: a finished question is sent after about a second.
const ask = async (q = Q) => { await say(q); await tick(1000); expect(sent()).toHaveLength(1); };

describe("when the second voice speaks", () => {
  it("speaks within a couple of seconds, then listens, then says what is happening", async () => {
    await ask(); await tick(2200);
    expect(texts()).toEqual(["Okay, I'm looking now."]);
    expect(h.spoken[0].passing).toBe(true);
    expect(hf.saying).toBe("Okay, I'm looking now.");
    expect(open()).toBe(false); // it must not hear itself
    await endLine();
    expect(open()).toBe(true);
    expect([hf.state, hf.listeningIn]).toEqual(["thinking", true]);
    await tick(5000); expect(h.spoken).toHaveLength(1); // not chatty
    await tick(4000); expect(texts()[1]).toBe("I'm reading the book now.");
  });
  it("the mic opening between its lines does not sound like your turn, and the tick keeps its distance", async () => {
    await ask(); await tick(2200); await endLine();
    expect(open()).toBe(true);
    await tick(3000); expect(sounds).toEqual(["open"]);
    await tick(2000); expect(sounds).toEqual(["open", "working"]);
  });
  it("does not leave a request that is no question waiting much longer", async () => {
    await say("in Walden tell me about the bean field");
    for (let i = 0; i < 50 && !sent().length; i++) await tick(100);
    await tick(2500);
    expect(texts()).toEqual(["Okay, I'm looking now."]);
  });
  it("a quick answer is the only thing said", async () => {
    await say(Q); await tick(1000); // sent a moment ago
    await act(async () => h.reply("He says goodbye.")); await tick(3000);
    expect(texts().at(-1)).toBe("He says goodbye.");
    expect(texts().length).toBeLessThanOrEqual(2);
  });
  it("nothing is said for things the app does itself", async () => {
    working = false;
    await ask(); await tick(15_000);
    expect(h.spoken).toEqual([]);
  });
  it("the answer waits for the line being said, and never overlaps it", async () => {
    await ask(); await tick(2200);
    await act(async () => h.reply("He says goodbye.")); await tick(600);
    expect(texts()).toEqual(["Okay, I'm looking now."]);
    await act(async () => h.spoken[0].end()); await tick(300);
    expect(texts()).toEqual(["Okay, I'm looking now.", "He says goodbye."]);
    await endLine(); await tick(20_000);
    expect(h.spoken).toHaveLength(2);
    expect(h.heard).toEqual([1]);
    expect(hf.state).toBe("listening");
  });
  it("carrying on with the sentence still works before it speaks", async () => {
    await say(Q);
    for (let i = 0; i < 30 && !sent().length; i++) await tick(100);
    await tick(600);
    await say(`${Q} in chapter two`); await tick(1000);
    expect(takeBack).toHaveBeenCalled();
    expect(h.spoken).toEqual([]);
  });
});

describe("what is said meanwhile", () => {
  const talkOver = async (t: string) => { await ask(); await tick(2200); await endLine(); await say(t); await tick(3500); };
  it("small talk is answered and goes no further", async () => {
    h.lines.aside = { do: "reply", say: "Still reading, almost there." };
    await talkOver("how is it going");
    expect(texts().at(-1)).toBe("Still reading, almost there.");
    await endLine();
    await act(async () => h.reply("He says goodbye.")); await tick(300); await endLine();
    expect(sent()).toEqual([Q]);
  });
  it("another question is kept, and sent after the answer", async () => {
    h.lines.aside = { do: "next", say: "Got it, that's next." };
    await talkOver("and list the places they visit");
    await endLine();
    await act(async () => h.reply("He says goodbye.")); await tick(300); await endLine();
    expect(sent()).toEqual([Q, "and list the places they visit"]);
  });
  it("a correction starts again with both", async () => {
    h.lines.aside = { do: "change", say: "" };
    await talkOver("no I meant his sister");
    expect(takeBack).toHaveBeenCalled();
    expect(sent()).toEqual([Q, `${Q}. no I meant his sister`]);
  });
  it("a correction after something was done is kept instead", async () => {
    takeBack.mockReturnValue(false);
    h.lines.aside = { do: "change", say: "" };
    await talkOver("no I meant his sister");
    expect(texts().at(-1)).toMatch(/right after this/);
    await endLine(); await act(async () => h.reply("He says goodbye.")); await tick(300); await endLine();
    expect(sent()[1]).toBe("no I meant his sister");
  });
  it("'never mind' stops it", async () => {
    await talkOver("never mind");
    expect(cancel).toHaveBeenCalledTimes(1);
    expect(texts().at(-1)).toBe("Okay, I've stopped.");
    await act(async () => h.reply("He says")); await endLine(); await tick(1000);
    expect(texts()).not.toContain("He says");
    expect(hf.state).toBe("listening");
  });
  it("'stop hands free' ends it all", async () => {
    await talkOver("stop hands free");
    expect(hf.active).toBe(false);
  });
});

it("a reply cut short is not counted as heard", async () => {
  await ask();
  await act(async () => h.reply("He says goodbye.")); await tick(300);
  await act(async () => h.spoken.at(-1)!.end("stopped"));
  expect(h.heard).toEqual([-1]);
});
