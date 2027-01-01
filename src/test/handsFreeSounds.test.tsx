import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

// Which sounds a hands-free conversation makes, and in what order: they are the
// only thing that says what is going on when nobody looks at the screen.
const h = vi.hoisted(() => {
  const h = { recs: [] as any[], refuse: 0, mute: false, spoken: [] as Array<{ text: string; done: () => void }>, reply: null as any, fail: null as any, leftover: [] as any[] };
  class FakeSR {
    onstart: any; onresult: any; onerror: any; onend: any; aborted = false;
    start() {
      if (h.refuse > 0) { h.refuse--; throw new DOMException("already started", "InvalidStateError"); }
      h.recs.push(this); if (!h.mute) this.onstart?.();
    }
    stop() {} abort() { this.aborted = true; }
  }
  (window as any).SpeechRecognition = FakeSR;
  return h;
});
const sendMessage = vi.fn((..._a: any[]) => new Promise<string>((r, x) => { h.reply = r; h.fail = x; }));
const takeBack = vi.fn(() => true);

const heard: string[] = [];
vi.mock("@/lib/sounds", () => ({ playSound: (k: string) => { heard.push(k); }, warmSounds: () => {} }));
vi.mock("sonner", () => ({ toast: Object.assign((t: string, o: any) => h.leftover.push([t, o]), { error: vi.fn(), success: vi.fn(), dismiss: vi.fn(), message: vi.fn() }) }));
vi.mock("@/context/AppContext", () => ({ useApp: () => ({ activeTab: "library", setActiveTab: () => {}, activeBookId: null }) }));
vi.mock("@/context/ChatContext", () => ({ useChat: () => ({ sendMessage, takeBackTurn: takeBack, messages: [] }) }));
vi.mock("@/hooks/useChatSettings", () => ({ useChatSettings: () => ({ voiceModel: "", handsFreeTtsRate: 1 }) }));
vi.mock("@/components/PocketScreen", () => ({ default: () => null }));
vi.mock("@/hooks/useReadAloud", () => ({
  useReadAloud: () => ({
    speak: (text: string, o?: any) => { h.spoken.push({ text, done: () => o?.onDone?.({ reason: "ended" }) }); },
    stop: () => {}, pause: () => {}, resume: () => {}, isAudioActive: () => false, progress: null,
  }),
}));

import { VoiceProvider, useVoice } from "@/context/VoiceContext";
import HandsFreeStrip from "@/components/HandsFreeStrip";
import { holdAppAudio } from "@/lib/appAudio";

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
let root: Root, box: HTMLElement, voice: ReturnType<typeof useVoice>;
const Grab = () => { voice = useVoice(); return null; };
const tick = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });
const mic = () => h.recs[h.recs.length - 1];
const say = (text: string, isFinal = true) => act(async () => { mic().onresult?.({ results: [Object.assign([{ transcript: text, confidence: 0.9 }], { isFinal })] }); });
const hide = (hidden: boolean) => act(async () => {
  Object.defineProperty(document, "hidden", { value: hidden, configurable: true });
  document.dispatchEvent(new Event("visibilitychange"));
});
const Q = "what does the miller say to his brother";

beforeEach(async () => {
  vi.useFakeTimers(); heard.length = 0;
  Object.assign(h, { recs: [], refuse: 0, mute: false, spoken: [], leftover: [] });
  sendMessage.mockClear(); takeBack.mockClear(); localStorage.clear();
  box = document.body.appendChild(document.createElement("div"));
  root = createRoot(box);
  await act(async () => { root.render(<VoiceProvider><Grab /><HandsFreeStrip /></VoiceProvider>); });
});
afterEach(async () => { await hide(false); await act(async () => root.unmount()); box.remove(); holdAppAudio("t", false); vi.useRealTimers(); });
const on = async () => { await act(async () => voice.handsFree.start()); await tick(50); };

describe("what hands-free sounds like", () => {
  it("your turn, once, however often the recogniser is replaced", async () => {
    await on();
    expect(heard).toEqual(["open"]);
    await act(async () => { mic().onend?.(); }); await tick(3000);
    await act(async () => { mic().onend?.(); }); await tick(3000);
    expect(h.recs.length).toBeGreaterThan(1);
    expect(heard).toEqual(["open"]);
  });

  it("a quick reply has no working sound, and then it is your turn again", async () => {
    await on(); await say(Q); await tick(2500);
    await act(async () => h.reply("He says no.")); await tick(600);
    expect(h.spoken).toHaveLength(1);
    await act(async () => h.spoken[0].done()); await tick(1500);
    expect(heard).toEqual(["open", "open"]);
  });

  it("a slow reply ticks, less and less often, and stops when it comes", async () => {
    await on(); await say(Q); await tick(2500);
    await tick(30_000);
    const ticks = heard.filter((k) => k === "working").length;
    expect(ticks).toBeGreaterThanOrEqual(3);
    expect(ticks).toBeLessThanOrEqual(5);
    await act(async () => h.reply("He says no.")); await tick(20_000);
    expect(heard.filter((k) => k === "working").length).toBe(ticks);
  });

  it("a reply that failed knocks before the sentence about it", async () => {
    await on(); await say(Q); await tick(2500);
    await act(async () => h.fail(new Error("no network"))); await tick(100);
    expect(heard[heard.length - 1]).toBe("trouble");
    expect(h.spoken).toHaveLength(0);
    await tick(400);
    expect(h.spoken[0].text).toMatch(/didn't go through/);
  });

  it("switched off during that knock, it says nothing", async () => {
    await on(); await say(Q); await tick(2500);
    await act(async () => h.fail(new Error("no network"))); await tick(100);
    await act(async () => voice.handsFree.stop()); await tick(1000);
    expect(h.spoken).toHaveLength(0);
  });

  it("switching off closes, once", async () => {
    await on(); await act(async () => voice.handsFree.stop()); await act(async () => voice.handsFree.stop());
    expect(heard).toEqual(["open", "close"]);
  });
});
