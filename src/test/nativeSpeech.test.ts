import { describe, it, expect, beforeEach } from "vitest";
import { createNativeRecognition, createNativeSynthesis, type NativeSpeechBridge } from "@/lib/nativeSpeech";

// A fake Android app: records what the page sends, and lets a test play the
// app's replies back through the same listener registry nativeShell uses.
function fakeApp() {
  const sent: Array<Record<string, unknown>> = [];
  const subs = new Map<string, Set<(m: any) => void>>();
  const bridge: NativeSpeechBridge = {
    send: (m) => { sent.push(m); },
    on: (type, cb) => {
      if (!subs.has(type)) subs.set(type, new Set());
      subs.get(type)!.add(cb);
      return () => { subs.get(type)!.delete(cb); };
    },
  };
  const app = (m: Record<string, unknown>) => { for (const cb of Array.from(subs.get(String(m.type)) || [])) cb(m); };
  const last = (type: string) => [...sent].reverse().find((m) => m.type === type) as any;
  return { bridge, sent, app, last };
}

describe("SpeechRecognition backed by the app", () => {
  let f: ReturnType<typeof fakeApp>;
  beforeEach(() => { f = fakeApp(); });

  it("runs one hands-free turn the way useHandsFree expects: start → result → end", () => {
    const Rec = createNativeRecognition(f.bridge);
    const rec = new Rec();
    const events: string[] = [];
    let finalText = "";
    rec.onstart = () => events.push("start");
    rec.onresult = (e: any) => {
      events.push("result");
      for (let i = 0; i < e.results.length; i++) if (e.results[i].isFinal) finalText += e.results[i][0].transcript;
    };
    rec.onend = () => events.push("end");
    rec.start();
    const { id, continuous } = f.last("listen");
    expect(continuous).toBe(false);
    f.app({ type: "listen-start", id });
    f.app({ type: "final", id, text: "What happens in chapter twenty?" });
    f.app({ type: "listen-end", id });
    expect(events).toEqual(["start", "result", "end"]);
    expect(finalText).toBe("What happens in chapter twenty?");
  });

  it("ignores events for other recognizers and after abort", () => {
    const Rec = createNativeRecognition(f.bridge);
    const rec = new Rec();
    const events: string[] = [];
    rec.onresult = () => events.push("result");
    rec.onend = () => events.push("end");
    rec.start();
    const { id } = f.last("listen");
    f.app({ type: "final", id: "someone-else", text: "nope" });
    rec.abort();
    expect(f.last("listen-stop")).toMatchObject({ id, flush: false });
    f.app({ type: "final", id, text: "too late" });
    f.app({ type: "listen-end", id });
    expect(events).toEqual(["end"]);
  });

  it("stop() asks the app to transcribe what was said before ending", () => {
    const Rec = createNativeRecognition(f.bridge);
    const rec = new Rec();
    rec.continuous = true;
    const finals: string[] = [];
    let ended = false;
    rec.onresult = (e: any) => { finals.push(e.results[e.resultIndex][0].transcript); };
    rec.onend = () => { ended = true; };
    rec.start();
    const { id, continuous } = f.last("listen");
    expect(continuous).toBe(true);
    f.app({ type: "final", id, text: "first thought" });
    rec.stop();
    expect(f.last("listen-stop")).toMatchObject({ id, flush: true });
    expect(ended).toBe(false); // waits for the flushed words
    f.app({ type: "final", id, text: "second thought" });
    f.app({ type: "listen-end", id });
    expect(finals).toEqual(["first thought", "second thought"]);
    expect(ended).toBe(true);
  });

  it("reports a refused microphone as not-allowed (hands-free then shuts itself off)", () => {
    const Rec = createNativeRecognition(f.bridge);
    const rec = new Rec();
    let error = "";
    rec.onerror = (e: any) => { error = e.error; };
    rec.start();
    const { id } = f.last("listen");
    f.app({ type: "listen-error", id, error: "not-allowed" });
    expect(error).toBe("not-allowed");
  });

  it("can be started again after it ends", () => {
    const Rec = createNativeRecognition(f.bridge);
    const rec = new Rec();
    rec.start();
    const first = f.last("listen").id;
    f.app({ type: "listen-end", id: first });
    rec.start();
    expect(f.last("listen").id).not.toBe(first);
  });
});

describe("speechSynthesis backed by the phone's TTS", () => {
  let f: ReturnType<typeof fakeApp>;
  beforeEach(() => { f = fakeApp(); });

  it("speaks a queue one utterance at a time, in order, with word boundaries", () => {
    const { Utterance, synthesis } = createNativeSynthesis(f.bridge);
    const log: string[] = [];
    const a = new Utterance("Hello there.");
    const b = new Utterance("Second sentence.");
    a.rate = 1.25;
    a.onstart = () => log.push("a:start");
    a.onboundary = (e: any) => log.push(`a:word@${e.charIndex}`);
    a.onend = () => log.push("a:end");
    b.onend = () => log.push("b:end");
    synthesis.speak(a);
    synthesis.speak(b);
    expect(f.sent.filter((m) => m.type === "tts-speak")).toHaveLength(1);
    const first = f.last("tts-speak");
    expect(first).toMatchObject({ text: "Hello there.", rate: 1.25 });
    expect(synthesis.speaking).toBe(true);
    expect(synthesis.pending).toBe(true);
    f.app({ type: "tts-start", id: first.id });
    f.app({ type: "tts-boundary", id: first.id, charIndex: 6, charLength: 5 });
    f.app({ type: "tts-end", id: first.id });
    const second = f.last("tts-speak");
    expect(second.text).toBe("Second sentence.");
    f.app({ type: "tts-end", id: second.id });
    expect(log).toEqual(["a:start", "a:word@6", "a:end", "b:end"]);
    expect(synthesis.speaking).toBe(false);
  });

  it("cancel() stops the phone, errors the queue, and ignores late events", () => {
    const { Utterance, synthesis } = createNativeSynthesis(f.bridge);
    const log: string[] = [];
    const a = new Utterance("One.");
    const b = new Utterance("Two.");
    a.onend = () => log.push("a:end");
    a.onerror = (e: any) => log.push(`a:${e.error}`);
    b.onerror = (e: any) => log.push(`b:${e.error}`);
    synthesis.speak(a);
    synthesis.speak(b);
    const id = f.last("tts-speak").id;
    synthesis.cancel();
    expect(f.last("tts-stop")).toBeTruthy();
    f.app({ type: "tts-end", id });
    expect(log).toEqual(["a:interrupted", "b:canceled"]);
    expect(synthesis.speaking).toBe(false);
    expect(f.sent.filter((m) => m.type === "tts-speak")).toHaveLength(1);
  });

  it("pause() + resume() picks up at the last word, not the start", () => {
    const { Utterance, synthesis } = createNativeSynthesis(f.bridge);
    const u = new Utterance("The quick brown fox jumps.");
    let ended = false;
    u.onend = () => { ended = true; };
    synthesis.speak(u);
    const first = f.last("tts-speak").id;
    f.app({ type: "tts-start", id: first });
    f.app({ type: "tts-boundary", id: first, charIndex: 10, charLength: 5 }); // "brown"
    synthesis.pause();
    f.app({ type: "tts-end", id: first }); // the stopped utterance — must not end ours
    expect(ended).toBe(false);
    synthesis.resume();
    const resumed = f.last("tts-speak");
    expect(resumed.text).toBe("brown fox jumps.");
    const words: number[] = [];
    u.onboundary = (e: any) => words.push(e.charIndex);
    f.app({ type: "tts-boundary", id: resumed.id, charIndex: 6, charLength: 3 }); // "fox" in the remainder
    expect(words).toEqual([16]); // …mapped back onto the full text
    f.app({ type: "tts-end", id: resumed.id });
    expect(ended).toBe(true);
  });

  it("offers one voice so ensureVoices() never waits", () => {
    const { synthesis } = createNativeSynthesis(f.bridge);
    expect(synthesis.getVoices().length).toBe(1);
  });
});
