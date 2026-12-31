import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

// "In hands-free, sometimes the messages do not send." Each test is one way
// that words which had been heard, or a turn that had been sent, went nowhere.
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
const sent = () => sendMessage.mock.calls.map((c) => c[0]);
const Q = "what does the miller say to his brother";

beforeEach(async () => {
  vi.useFakeTimers();
  Object.assign(h, { recs: [], refuse: 0, mute: false, spoken: [], leftover: [] });
  sendMessage.mockClear(); takeBack.mockClear(); localStorage.clear();
  box = document.body.appendChild(document.createElement("div"));
  root = createRoot(box);
  await act(async () => { root.render(<VoiceProvider><Grab /><HandsFreeStrip /></VoiceProvider>); });
});
afterEach(async () => { await hide(false); await act(async () => root.unmount()); box.remove(); holdAppAudio("t", false); vi.useRealTimers(); });
const on = async () => { await act(async () => voice.handsFree.start()); await tick(50); };

describe("hands-free loses nothing it has heard", () => {
  it("a recogniser that refuses to start is tried again", async () => {
    h.refuse = 2;
    await on();
    await tick(3000);
    expect(h.recs).toHaveLength(1);
    await say(Q); await tick(2500);
    expect(sent()).toEqual([Q]);
  });

  it("a recogniser that goes silent without closing is replaced", async () => {
    await on();
    const first = mic();
    await tick(60_000);
    expect(first.aborted).toBe(true);
    await say(Q); await tick(2500);
    expect(sent()).toEqual([Q]);
  });

  it("the page is hidden before the pause is over: a whole question is sent", async () => {
    await on(); await say(Q); await tick(300);
    await hide(true);
    expect(sent()).toEqual([Q]);
  });

  it("hidden mid-sentence: the words wait, and join what is said on return", async () => {
    await on(); await say("tell me about the"); await tick(300);
    await hide(true); await tick(20_000);
    expect(sent()).toEqual([]);
    await hide(false); await tick(500);
    await say("miller and his brother"); await tick(3500);
    expect(sent()).toEqual(["tell me about the miller and his brother"]);
  });

  it("a sound starting in the app does not swallow the question", async () => {
    await on(); await say(Q); await tick(300);
    act(() => holdAppAudio("t", true)); await tick(100);
    expect(sent()).toEqual([Q]);
  });

  it("said while it was thinking: sent next, after the reply", async () => {
    await on(); await say(Q); await tick(2500);
    await tick(6000); // long past the carry-on window
    await say(`${Q} also list every place they visit`); await tick(4000);
    expect(takeBack).not.toHaveBeenCalled();
    expect(sent()).toEqual([Q]);
    await act(async () => { h.reply("He says goodbye."); }); await tick(300);
    expect(h.spoken[0].text).toBe("He says goodbye.");
    expect(mic().aborted).toBe(true); // it must not hear itself
    await act(async () => { h.spoken[0].done(); }); await tick(100);
    expect(sent()).toEqual([Q, "also list every place they visit"]);
  });

  it("the reply arrives while someone is talking: it waits for them to finish", async () => {
    await on(); await say(Q); await tick(2500); await tick(6000);
    await say(`${Q} also list every place`, false); await tick(200);
    await act(async () => { h.reply("He says goodbye."); }); await tick(300);
    expect(h.spoken).toEqual([]);
    await say(`${Q} also list every place they visit`); await tick(5000);
    expect(h.spoken).toHaveLength(1);
    await act(async () => { h.spoken[0].done(); }); await tick(100);
    expect(sent()[1]).toBe("also list every place they visit");
  });

  it("'stop hands free' is obeyed while it is thinking", async () => {
    await on(); await say(Q); await tick(2500); await tick(6000);
    await say(`${Q} stop hands free`); await tick(1000);
    expect(voice.handsFree.active).toBe(false);
    expect(h.leftover).toEqual([]);
  });

  it("switched off before the pause was over: the words are offered, not lost", async () => {
    await on(); await say(Q); await tick(300);
    await act(async () => voice.handsFree.stop());
    expect(sent()).toEqual([]);
    expect(h.leftover).toHaveLength(1);
    await act(async () => h.leftover[0][1].action.onClick());
    expect(sent()).toEqual([Q]);
  });

  it("Send now sends without waiting, for a room that never goes quiet", async () => {
    await on(); await say(Q); await tick(100);
    await act(async () => (box.querySelector('[aria-label="Send now"]') as HTMLElement).click());
    expect(sent()).toEqual([Q]);
  });
});
