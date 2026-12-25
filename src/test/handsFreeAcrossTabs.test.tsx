import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

// The reported bug: "it created a notebook and then opened the notebook and
// the hands free was disabled". Real hook, real provider, real strip; only the
// contexts, the voice and the browser's recogniser are stand-ins.
const h = vi.hoisted(() => {
  const h = { recs: [] as any[], spoken: [] as Array<{ text: string; done?: () => void }>, setTab: (_: string) => {}, reply: null as any, messages: [] as any[] };
  class FakeSR {
    onstart: any; onresult: any; onerror: any; onend: any; aborted = false;
    start() { h.recs.push(this); this.onstart?.(); }
    stop() {} abort() { this.aborted = true; }
  }
  (window as any).SpeechRecognition = FakeSR;
  return h;
});
const sendMessage = vi.fn((..._a: any[]) => new Promise<string>((r) => { h.reply = r; }));

vi.mock("@/context/AppContext", async () => {
  const React = await import("react");
  const Ctx = React.createContext<any>(null);
  return {
    useApp: () => React.useContext(Ctx),
    TestApp: ({ children }: any) => {
      const [activeTab, setActiveTab] = React.useState("chat");
      h.setTab = setActiveTab;
      return React.createElement(Ctx.Provider, { value: { activeTab, setActiveTab, activeBookId: null } }, children);
    },
  };
});
vi.mock("@/context/ChatContext", () => ({ useChat: () => ({ sendMessage, messages: h.messages }) }));
vi.mock("@/hooks/useChatSettings", () => ({ useChatSettings: () => ({ voiceModel: "", handsFreeTtsRate: 1 }) }));
vi.mock("@/components/PocketScreen", () => ({ default: () => null }));
vi.mock("@/hooks/useReadAloud", () => ({
  useReadAloud: () => ({
    speak: (text: string, o?: any) => { h.spoken.push({ text, done: () => o?.onDone?.({ reason: "ended" }) }); },
    stop: () => {}, pause: () => {}, resume: () => {}, isAudioActive: () => false, progress: null,
  }),
}));

import * as AppCtx from "@/context/AppContext";
import { VoiceProvider, useVoice } from "@/context/VoiceContext";
import HandsFreeStrip from "@/components/HandsFreeStrip";
import { holdAppAudio } from "@/lib/appAudio";

const TestApp = (AppCtx as any).TestApp;
const ChatTab = () => { const { handsFree } = useVoice(); return <button onClick={handsFree.toggle}>mic {handsFree.state}</button>; };
const Shell = () => { const { activeTab } = AppCtx.useApp() as any; return <><HandsFreeStrip />{activeTab === "chat" ? <ChatTab /> : <p>tab {activeTab}</p>}</>; };

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
let root: Root;
let box: HTMLElement;
/** The innermost element whose own text matches. */
const find = (t: string | RegExp) =>
  Array.from(box.querySelectorAll("*")).find((e) => {
    const own = Array.from(e.childNodes).filter((n) => n.nodeType === 3).map((n) => n.textContent).join("");
    return typeof t === "string" ? own === t : t.test(own);
  }) as HTMLElement | undefined;
const click = (e?: Element | null) => act(async () => { (e as HTMLElement).click(); });

const tick = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });
const mic = () => h.recs[h.recs.length - 1];
const say = (text: string) => act(async () => { mic().onresult({ results: [Object.assign([{ transcript: text, confidence: 0.9 }], { isFinal: true })] }); });

beforeEach(async () => {
  vi.useFakeTimers();
  h.recs = []; h.spoken = []; h.messages = []; sendMessage.mockClear(); localStorage.clear();
  box = document.body.appendChild(document.createElement("div"));
  root = createRoot(box);
  await act(async () => { root.render(<TestApp><VoiceProvider><Shell /></VoiceProvider></TestApp>); });
  await click(find(/^mic/));
  await tick(50);
});
afterEach(async () => { await act(async () => root.unmount()); box.remove(); holdAppAudio("t", false); vi.useRealTimers(); });

describe("hands-free on every tab", () => {
  it("the AI opens a notebook mid-turn; the reply is spoken and the next question is heard there", async () => {
    await say("make a notebook about frogs and open it please");
    await tick(1600);
    expect(sendMessage).toHaveBeenCalledTimes(1);
    act(() => h.setTab("wiki")); // open_view: Chat unmounts here
    expect(find("tab wiki")).toBeTruthy();
    await act(async () => { h.reply("Your frog notebook is open."); });
    expect(h.spoken.map((s) => s.text)).toEqual(["Your frog notebook is open."]);
    await act(async () => { h.spoken[0].done!(); });
    await tick(800);
    expect(find("Listening. Just talk.")).toBeTruthy();
    await say("what should I add first please");
    await tick(1600);
    expect(sendMessage).toHaveBeenCalledTimes(2);
    expect(sendMessage.mock.calls[1][0]).toBe("what should I add first please");
  });

  it("'switch back to the chat tab' works at once, without a model, and listening goes on", async () => {
    act(() => h.setTab("wiki"));
    await say("switch back to the chat tab");
    await tick(750);
    expect(find(/^mic/)).toBeTruthy();
    expect(sendMessage).not.toHaveBeenCalled();
    expect(h.spoken.map((s) => s.text)).toEqual(["Chat."]);
    await act(async () => { h.spoken[0].done!(); });
    await tick(800);
    expect(find("mic listening")).toBeTruthy();
    await say("go back");
    await tick(750);
    expect(find("tab wiki")).toBeTruthy();
  });

  it("does not take a book being read aloud for the user", async () => {
    act(() => h.setTab("viewer"));
    const before = mic();
    act(() => holdAppAudio("t", true));
    await tick(25_000); // past the 20 s safety valve
    expect(before.aborted).toBe(true);
    expect(mic()).toBe(before);
    expect(find("Waiting for the sound to stop")).toBeTruthy();
    act(() => holdAppAudio("t", false));
    await tick(400);
    expect(mic()).not.toBe(before);
    expect(find("Listening. Just talk.")).toBeTruthy();
  });

  it("'repeat that' says the last reply again without a model", async () => {
    h.messages = [{ role: "user", content: "hi" }, { role: "assistant", content: "Frogs sing on p. 3." }];
    act(() => h.setTab("library"));
    await say("can you repeat the last message please");
    await tick(750);
    expect(sendMessage).not.toHaveBeenCalled();
    expect(h.spoken.map((s) => s.text)).toEqual(["Frogs sing on p. 3."]);
  });

  it("Stop on the strip ends it", async () => {
    act(() => h.setTab("library"));
    await click(box.querySelector('[aria-label="Stop hands-free"]'));
    expect(find("Listening. Just talk.")).toBeUndefined();
    expect(mic().aborted).toBe(true);
  });
});
