import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

// Hands-free in the Android app, with other people around: the app's messages
// go in at one end (a pretend message port) and only what should be sent or
// said comes out at the other.
const h = vi.hoisted(() => {
  const h = { out: [] as any[], spoken: [] as any[], speech: [] as string[], reply: null as any, cancelled: 0 };
  (window as any).BookwormNative = { postMessage: (s: string) => h.out.push(JSON.parse(s)), onmessage: null };
  return h;
});
const sendMessage = vi.fn((..._a: any[]) => new Promise<string>((r) => { h.reply = r; }));
vi.mock("sonner", () => ({ toast: Object.assign(vi.fn(), { error: vi.fn(), success: vi.fn(), dismiss: vi.fn(), message: vi.fn() }) }));
vi.mock("@/context/AppContext", () => ({ useApp: () => ({ activeTab: "library", setActiveTab: () => {}, activeBookId: null }) }));
vi.mock("@/context/ChatContext", () => ({ useChat: () => ({ sendMessage, takeBackTurn: () => true, abort: () => { h.cancelled++; }, messages: [] }) }));
vi.mock("@/hooks/useChatSettings", () => ({ useChatSettings: () => ({ voiceModel: "", handsFreeTtsRate: 1 }) }));
vi.mock("@/components/PocketScreen", () => ({ default: () => null }));
vi.mock("@/hooks/useReadAloud", () => {
  const api = {
    speak: (text: string, o?: any) => { h.spoken.push({ text, done: (reason = "ended") => o?.onDone?.({ reason }) }); },
    stop: () => { h.speech.push("stop"); h.spoken[h.spoken.length - 1]?.done("stopped"); },
    pause: () => h.speech.push("pause"), resume: () => h.speech.push("resume"), isAudioActive: () => false, progress: null,
  };
  return { useReadAloud: () => api };
});

import "@/lib/nativeShell";
import { VoiceProvider, useVoice } from "@/context/VoiceContext";
import HandsFreeStrip from "@/components/HandsFreeStrip";
import { TeachVoice, LINES } from "@/components/OnlyMeRows";

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
let root: Root, box: HTMLElement, voice: ReturnType<typeof useVoice>;
const Grab = () => { voice = useVoice(); return null; };
const tick = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });
const app = (type: string, fields: object = {}) => act(async () => { (window as any).BookwormNative.onmessage({ data: JSON.stringify({ type, ...fields }) }); });
const sent = () => sendMessage.mock.calls.map((c) => c[0]);
const told = (type: string) => h.out.filter((m) => m.type === type);
const openId = () => { const l = told("listen"); const last = l[l.length - 1]; return last && !h.out.some((m) => m.type === "listen-stop" && m.id === last.id) ? last.id : null; };
let started = new Set<string>();
/** The app hears one stretch of speech and says what it was. */
const hear = async (text: string, mark: object) => {
  const id = openId();
  if (!id) throw new Error("the microphone is not open");
  if (!started.has(id)) { started.add(id); await app("listen-start", { id }); }
  await app("speech-start", { id });
  await app("final", { id, text, voice: mark });
  await app("speech-end", { id });
};
const ME = { score: 0.62, seconds: 2.5, db: -25, myDb: -26 };
const FRIEND = { score: 0.08, seconds: 2, db: -30, myDb: -26 };
const Q = "what does the miller say to his brother";

beforeEach(async () => {
  vi.useFakeTimers(); localStorage.clear();
  Object.assign(h, { out: [], spoken: [], speech: [], cancelled: 0 }); started = new Set();
  sendMessage.mockClear();
  box = document.body.appendChild(document.createElement("div"));
  root = createRoot(box);
  await act(async () => { root.render(<VoiceProvider><Grab /><HandsFreeStrip /></VoiceProvider>); });
  await app("info", { version: "4.10.0-native", voices: true, voiceprint: true, earbud: true, barge: true });
  await act(async () => voice.handsFree.start()); await tick(100);
});
afterEach(async () => { await act(async () => root.unmount()); box.remove(); vi.useRealTimers(); });
const button = (words: string) => [...box.querySelectorAll("button")].find((b) => b.textContent === words || b.getAttribute("aria-label") === words)!;

describe("hands-free around other people", () => {
  it("answers them, and leaves the person beside them out", async () => {
    await hear("is this seat taken", FRIEND); await tick(4000);
    expect(sent()).toEqual([]);
    expect(box.textContent).toContain("That didn't sound like you");
    await tick(16_000);
    await hear(Q, ME); await tick(3000);
    expect(sent()).toEqual([Q]);
  });

  it("'It was me' sends the words, and the app learns from them", async () => {
    await hear(Q, FRIEND); await tick(500);
    await act(async () => button("It was me").click()); await tick(200);
    expect(sent()).toEqual([Q]);
    expect(told("voice-me")).toHaveLength(1);
  });

  it("a conversation beside it: it goes quiet, sends none of it, and comes back when told", async () => {
    await hear("hi how are you doing", ME); await tick(2600);
    expect(sent()).toHaveLength(1); // the first words can't be told from a question
    await hear("good and you", FRIEND); await tick(1500);
    await hear("great did you get the tickets", ME); await tick(1000);
    await hear("yes for friday", FRIEND); await tick(500);
    expect(voice.handsFree.paused).toBe("talking");
    expect(h.cancelled).toBe(1);
    await act(async () => h.reply("I'm doing well!")); await tick(1000);
    expect(h.spoken).toEqual([]);
    const before = sent().length;
    await hear("perfect see you then", ME); await tick(4000);
    expect(sent()).toHaveLength(before);
    await hear("okay bookworm I'm back", ME); await tick(500);
    expect(voice.handsFree.paused).toBeNull();
    await hear(Q, ME); await tick(3000);
    expect(sent().pop()).toBe(Q);
  });
});

describe("the earbud", () => {
  it("tap while it listens: the mic is let go, and the next tap opens it with the words kept", async () => {
    await hear("tell me about the", ME); await tick(200);
    await app("earbud-tap"); await tick(100);
    expect(voice.handsFree.paused).toBe("tap");
    expect(openId()).toBeNull();
    expect(told("handsfree-state").pop().state).toBe("paused");
    await tick(60_000);
    expect(sent()).toEqual([]); expect(openId()).toBeNull();
    await app("earbud-tap"); await tick(600);
    await hear("miller and his brother", ME); await tick(4000);
    expect(sent()).toEqual(["tell me about the miller and his brother"]);
  });

  it("tap during a reply: it stops there, and the next tap says the rest", async () => {
    await hear(Q, ME); await tick(3000);
    await act(async () => h.reply("He says goodbye.")); await tick(500);
    expect(h.spoken).toHaveLength(1);
    await app("earbud-tap"); await tick(10_000);
    expect(h.speech).toEqual(["pause"]);
    await app("earbud-tap"); await tick(100);
    expect(h.speech).toEqual(["pause", "resume"]);
    await act(async () => h.spoken[0].done()); await tick(1500);
    expect(openId()).not.toBeNull(); // and the conversation goes on
  });

  it("tap while it is thinking: the answer waits for the next one", async () => {
    await hear(Q, ME); await tick(3000);
    await app("earbud-tap");
    await act(async () => h.reply("He says goodbye.")); await tick(5000);
    expect(h.spoken).toEqual([]);
    await app("earbud-tap"); await tick(500);
    expect(h.spoken.map((s) => s.text)).toEqual(["He says goodbye."]);
  });

  it("paused is not forgotten for ever, and Stop still stops", async () => {
    await app("earbud-tap"); await tick(10 * 60_000);
    expect(voice.handsFree.active).toBe(true);
    await tick(25 * 60_000);
    expect(voice.handsFree.active).toBe(false);
    expect(voice.handsFree.paused).toBeNull();
    await app("earbud-tap"); await tick(100);
    expect(voice.handsFree.paused).toBeNull(); // nothing on, nothing to pause
  });

  it("the row and its button say so", async () => {
    await act(async () => button("Pause hands-free").click());
    expect(box.textContent).toContain("Paused. Tap your earbud to carry on.");
    await act(async () => button("Carry on").click());
    expect(voice.handsFree.paused).toBeNull();
  });
});

describe("teaching it a voice", () => {
  it("counts the sentences, keeps them, and starts over when they don't match", async () => {
    const closed = vi.fn();
    await act(async () => { root.render(<VoiceProvider><Grab /><TeachVoice onClose={closed} /></VoiceProvider>); }); await tick(100);
    expect(voice.handsFree.active).toBe(false);
    expect(told("voice-learn").map((m) => m.step)).toContain("start");
    const read = async (from: number) => { for (let i = from; i <= LINES.length; i++) { await hear(LINES[i - 1], { seconds: 4, db: -25, learned: i }); await tick(300); } };
    await hear("uh", { seconds: 0.4, db: -25, learned: 0 });
    expect(document.body.textContent).toContain("the whole sentence in one go");
    await read(1);
    expect(told("voice-learn").pop().step).toBe("keep");
    await app("voiceprint", { on: false, why: "mixed" }); await tick(600);
    expect(closed).not.toHaveBeenCalled();
    expect(document.body.textContent).toContain("didn't sound like one person");
    await read(1);
    await app("voiceprint", { on: true, why: "" }); await tick(100);
    expect(closed).toHaveBeenCalled();
  });
});
