import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { foldTranscript, listenForTurn, type TurnListenerOpts } from "@/lib/turnListener";
import { turnWaitMs } from "@/lib/turnEnd";

let open: any[] = [];
class FakeSR {
  onstart: any; onresult: any; onerror: any; onend: any; onspeechstart: any; onspeechend: any;
  aborted = false; stopped = false;
  start() { open.push(this); this.onstart?.(); }
  stop() { this.stopped = true; }
  abort() { this.aborted = true; }
  say(...parts: Array<[string, boolean, number?]>) {
    this.onresult?.({ results: parts.map(([transcript, isFinal, confidence = 0.9]) => Object.assign([{ transcript, confidence }], { isFinal })) });
  }
}
const last = () => open[open.length - 1];
function listen(extra: Partial<TurnListenerOpts> = {}) {
  const onDone = vi.fn();
  const l = listenForTurn({ SR: FakeSR as any, waitMs: (t) => turnWaitMs(t), onDone, ...extra });
  return { l, onDone };
}

beforeEach(() => { open = []; vi.useFakeTimers(); });
afterEach(() => vi.useRealTimers());

describe("listenForTurn", () => {
  it("a breath in the middle does not send, even when the browser closes the recogniser on it", () => {
    const { onDone } = listen();
    last().say(["make me a notebook about", true]);
    vi.advanceTimersByTime(900);
    last().onend(); // the old code sent the message here
    expect(onDone).not.toHaveBeenCalled();
    expect(open).toHaveLength(2);
    vi.advanceTimersByTime(1500);
    last().say(["tree frogs please", true]);
    vi.advanceTimersByTime(1400);
    expect(onDone).not.toHaveBeenCalled();
    vi.advanceTimersByTime(200);
    expect(onDone).toHaveBeenCalledTimes(1);
    expect(onDone).toHaveBeenCalledWith("make me a notebook about tree frogs please");
    expect(last().aborted).toBe(true);
  });

  it("any new word starts the wait over, final or not", () => {
    const { onDone } = listen();
    last().say(["tell me about frogs", false]);
    vi.advanceTimersByTime(1900);
    last().say(["tell me about frogs that glow", false]);
    vi.advanceTimersByTime(1900);
    expect(onDone).not.toHaveBeenCalled();
    vi.advanceTimersByTime(200);
    expect(onDone).toHaveBeenCalledWith("tell me about frogs that glow");
  });

  it("re-punctuating the same words does not", () => {
    const { onDone } = listen();
    last().say(["what is a tree frog", false]);
    vi.advanceTimersByTime(1000);
    last().say(["What is a tree frog?", true]);
    vi.advanceTimersByTime(600);
    expect(onDone).toHaveBeenCalledWith("What is a tree frog?");
  });

  it("the browser's late final version of the same words does not either", () => {
    const { onDone } = listen();
    last().say(["what happens in chapter two", false]);
    vi.advanceTimersByTime(1000);
    last().say(["What happens in chapter 2?", true]);
    vi.advanceTimersByTime(600);
    expect(onDone).toHaveBeenCalledWith("What happens in chapter 2?");
  });

  it("times the pause already running again when the setting changes", () => {
    let wait = 6000;
    const { l, onDone } = listen({ waitMs: () => wait });
    last().say(["tell me about frogs", true]);
    vi.advanceTimersByTime(1000);
    wait = 1300;
    l.recheck();
    vi.advanceTimersByTime(299);
    expect(onDone).not.toHaveBeenCalled();
    vi.advanceTimersByTime(2);
    expect(onDone).toHaveBeenCalledWith("tell me about frogs");
  });

  it("silence hands back an empty turn, and so does um", () => {
    const a = listen(); last().onend(); expect(a.onDone).toHaveBeenCalledWith("");
    const b = listen(); last().say(["um", true]); vi.advanceTimersByTime(5000); expect(b.onDone).toHaveBeenCalledWith("");
  });

  it("a barge-in check gives up on a cough", () => {
    const { onDone } = listen({ giveUpMs: 4000 });
    vi.advanceTimersByTime(4000);
    expect(onDone).toHaveBeenCalledWith("");
  });

  it("keeps the words when the engine breaks, and does not restart forever", () => {
    const { onDone } = listen();
    last().say(["tell me about the", true]);
    last().onerror({ error: "network" });
    last().onend();
    expect(onDone).toHaveBeenCalledWith("tell me about the");
    const b = listen();
    last().say(["tell me about the", true]);
    last().onend(); // it had heard something, so this one was alive
    for (let i = 1; i <= 3; i++) { last().onend(); vi.advanceTimersByTime(300 * i); }
    expect(b.onDone).toHaveBeenCalledWith("tell me about the");
  });

  it("cancel drops everything", () => {
    const { l, onDone } = listen();
    last().say(["hello there", true]);
    l.cancel();
    vi.advanceTimersByTime(10000);
    expect(onDone).not.toHaveBeenCalled();
  });

  it("Android: growing repeats are one sentence, within a session and across a restart", () => {
    const { onDone } = listen({ repeats: true });
    last().say(["open", true, 0], ["open my", true, 0], ["open my frog notebook", true]);
    last().onend();
    last().say(["open my frog notebook and read it", true]);
    vi.advanceTimersByTime(2100);
    expect(onDone).toHaveBeenCalledWith("open my frog notebook and read it");
    expect(foldTranscript("no", "no", false)).toBe("no no");
  });

  it("the app: waits while a voice is going, and counts the pause it already sat through", () => {
    const { onDone } = listen({ native: true });
    last().say(["…", false]);
    vi.advanceTimersByTime(8000); // one long breathless sentence
    expect(onDone).not.toHaveBeenCalled();
    last().say(["Make a notebook about frogs.", true]);
    vi.advanceTimersByTime(1000);
    expect(onDone).not.toHaveBeenCalled();
    vi.advanceTimersByTime(150); // 2000 - 900
    expect(onDone).toHaveBeenCalledTimes(1);
  });

  it("the app: a cough does not hold the turn open", () => {
    const { onDone } = listen({ native: true });
    last().say(["Make a notebook about frogs.", true]);
    last().say(["Make a notebook about frogs.", true], ["…", false]);
    vi.advanceTimersByTime(3000);
    expect(onDone).not.toHaveBeenCalled();
    last().onspeechend();
    vi.advanceTimersByTime(10);
    expect(onDone).toHaveBeenCalledWith("Make a notebook about frogs.");
    // An older app that never says the voice stopped.
    const b = listen({ native: true });
    last().say(["Make a notebook about frogs.", true], ["…", false]);
    vi.advanceTimersByTime(12_000);
    expect(last().stopped).toBe(true);
    vi.advanceTimersByTime(2100);
    expect(b.onDone).toHaveBeenCalled();
  });
});

describe("not deciding on silence nobody could have filled", () => {
  it("a recogniser reopened mid-turn gets time to hear someone still talking", () => {
    const { onDone } = listen();
    last().say(["what does the miller do", true]);
    vi.advanceTimersByTime(1400);
    last().onend(); // closed 0.1 s before the turn would have been sent
    vi.advanceTimersByTime(900);
    expect(onDone).not.toHaveBeenCalled();
    last().onspeechstart(); // a voice; its words are still on the way
    vi.advanceTimersByTime(2000);
    expect(onDone).not.toHaveBeenCalled();
    last().say(["when the river rises", true]);
    vi.advanceTimersByTime(2600);
    expect(onDone).toHaveBeenCalledWith("what does the miller do when the river rises");
  });

  it("words queued behind a stuck page are let in before the turn ends", () => {
    const { onDone } = listen();
    last().say(["tell me about frogs", false]);
    vi.setSystemTime(Date.now() + 3000); // the page froze: the timer comes late
    vi.advanceTimersByTime(2000);
    expect(onDone).not.toHaveBeenCalled();
    last().say(["tell me about frogs that glow", false]);
    vi.advanceTimersByTime(1900);
    expect(onDone).not.toHaveBeenCalled();
    vi.advanceTimersByTime(200);
    expect(onDone).toHaveBeenCalledWith("tell me about frogs that glow");
  });
});
