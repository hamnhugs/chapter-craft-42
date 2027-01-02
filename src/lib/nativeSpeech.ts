// Web Speech stand-ins backed by the BookWorm Android app (see nativeShell.ts).
//
// The rest of the app keeps talking to `SpeechRecognition` and
// `speechSynthesis` exactly as it does in Chrome; inside the app those names
// resolve to these classes, which forward to the phone:
//
//   • Recognition: the app's microphone service segments speech with Silero
//     VAD and transcribes each turn on the phone with Moonshine (sherpa-onnx).
//     It keeps working with the screen off — Chrome's recognizer aborts the
//     moment the page is hidden.
//   • Synthesis: Android's TextToSpeech, which also keeps speaking with the
//     screen off. Android WebView's own speechSynthesis is unreliable (often
//     no voices at all), and the browser voice is hands-free's fallback when
//     Inworld is off.
//
// Only the slice of each API this app uses is implemented. Kept free of app
// imports so it can be unit-tested with a fake bridge.

type Msg = { type: string; [key: string]: unknown };
export interface NativeSpeechBridge {
  send: (msg: Msg) => void;
  on: (type: string, cb: (msg: Msg) => void) => () => void;
  /** False: these words are not for us. `voice` is what the app said of them. */
  admit?: (text: string, voice: unknown) => boolean;
}

let ids = 0;
const nextId = () => `${Date.now().toString(36)}-${++ids}`;

function fire(target: EventTarget, type: string, props: Record<string, unknown> = {}): void {
  const ev = new Event(type);
  for (const [k, v] of Object.entries(props)) {
    try { Object.defineProperty(ev, k, { value: v, enumerable: true }); } catch { /* no-op */ }
  }
  const handler = (target as unknown as Record<string, unknown>)[`on${type}`];
  target.dispatchEvent(ev);
  if (typeof handler === "function") {
    try { (handler as (e: Event) => void).call(target, ev); } catch (e) { console.warn("[native speech]", type, e); }
  }
}

/** One final result, shaped like SpeechRecognitionResult. */
function result(transcript: string) {
  const alt = { transcript, confidence: 0.9 };
  const r: Record<string | number, unknown> = { 0: alt, length: 1, isFinal: true, item: () => alt };
  return r;
}

export function createNativeRecognition(bridge: NativeSpeechBridge) {
  return class NativeSpeechRecognition extends EventTarget {
    continuous = false;
    interimResults = false;
    lang = "en-US";
    maxAlternatives = 1;
    processLocally = true;
    onstart: ((e: Event) => void) | null = null;
    onresult: ((e: Event) => void) | null = null;
    onerror: ((e: Event) => void) | null = null;
    onend: ((e: Event) => void) | null = null;
    onspeechstart: ((e: Event) => void) | null = null;
    onspeechend: ((e: Event) => void) | null = null;

    private id: string | null = null;
    private results: ReturnType<typeof result>[] = [];
    private offs: Array<() => void> = [];

    start(): void {
      if (this.id) throw new DOMException("recognition has already started", "InvalidStateError");
      const id = nextId();
      this.id = id;
      this.results = [];
      const mine = (m: Msg) => m.id === id && this.id === id;
      this.offs = [
        bridge.on("listen-start", (m) => { if (mine(m)) fire(this, "start"); }),
        bridge.on("speech-start", (m) => {
          if (!mine(m)) return;
          fire(this, "speechstart");
          // A placeholder interim so "listening…" UIs show that speech was heard.
          if (this.interimResults) {
            const alt = { transcript: "…", confidence: 0 };
            const interim = { 0: alt, length: 1, isFinal: false, item: () => alt };
            fire(this, "result", { resultIndex: this.results.length, results: [...this.results, interim] });
          }
        }),
        // After any "final" for the same stretch. Older app versions never send it.
        bridge.on("speech-end", (m) => { if (mine(m)) fire(this, "speechend"); }),
        bridge.on("final", (m) => {
          if (!mine(m)) return;
          const text = String(m.text || "").trim();
          if (!text) return;
          // Somebody else's words, or a pause (lib/whoSpoke.ts). Left out here,
          // like a cough, so nothing further on ever sees them. It may close
          // this recogniser, so ask whether it is still ours.
          if (bridge.admit && !bridge.admit(text, m.voice)) return;
          if (!mine(m)) return;
          this.results.push(result(text));
          fire(this, "result", { resultIndex: this.results.length - 1, results: [...this.results] });
        }),
        bridge.on("listen-error", (m) => {
          if (!mine(m)) return;
          fire(this, "error", { error: String(m.error || "audio-capture"), message: String(m.message || "") });
        }),
        bridge.on("listen-end", (m) => { if (mine(m)) this.finish(); }),
      ];
      bridge.send({ type: "listen", id, continuous: this.continuous });
    }

    /** Finish the turn: the app transcribes whatever was said so far first. */
    stop(): void {
      if (!this.id) return;
      bridge.send({ type: "listen-stop", id: this.id, flush: true });
    }

    /** Drop the turn now; anything the app still sends for it is ignored. */
    abort(): void {
      if (!this.id) return;
      bridge.send({ type: "listen-stop", id: this.id, flush: false });
      this.finish();
    }

    private finish(): void {
      if (!this.id) return;
      this.id = null;
      for (const off of this.offs) off();
      this.offs = [];
      fire(this, "end");
    }
  };
}

const NATIVE_VOICE = {
  name: "Phone voice",
  lang: "en-US",
  voiceURI: "android-tts",
  localService: true,
  default: true,
};

export function createNativeSynthesis(bridge: NativeSpeechBridge) {
  class NativeUtterance extends EventTarget {
    text: string;
    rate = 1;
    pitch = 1;
    volume = 1;
    lang = "en-US";
    voice: unknown = null;
    onstart: ((e: Event) => void) | null = null;
    onend: ((e: Event) => void) | null = null;
    onerror: ((e: Event) => void) | null = null;
    onboundary: ((e: Event) => void) | null = null;
    onpause: ((e: Event) => void) | null = null;
    onresume: ((e: Event) => void) | null = null;
    onmark: ((e: Event) => void) | null = null;
    constructor(text = "") { super(); this.text = String(text); }
  }

  class NativeSynthesis extends EventTarget {
    onvoiceschanged: ((e: Event) => void) | null = null;
    paused = false;
    private queue: NativeUtterance[] = [];
    private current: NativeUtterance | null = null;
    private currentId: string | null = null;
    /** Where in current.text the native utterance begins (after a resume). */
    private offset = 0;
    /** Last word boundary heard — pause/resume restarts from here. */
    private lastBoundary = 0;
    private started = false;

    constructor() {
      super();
      bridge.on("tts-start", (m) => {
        if (m.id !== this.currentId || !this.current) return;
        if (!this.started) { this.started = true; fire(this.current, "start", { utterance: this.current, charIndex: 0, elapsedTime: 0, name: "" }); }
      });
      bridge.on("tts-boundary", (m) => {
        if (m.id !== this.currentId || !this.current) return;
        const charIndex = this.offset + Number(m.charIndex || 0);
        this.lastBoundary = charIndex;
        fire(this.current, "boundary", {
          utterance: this.current, name: "word", charIndex,
          charLength: Number(m.charLength || 0), elapsedTime: 0,
        });
      });
      bridge.on("tts-end", (m) => { if (m.id === this.currentId) this.settle("end"); });
      bridge.on("tts-error", (m) => { if (m.id === this.currentId) this.settle("error", "synthesis-failed"); });
    }

    get speaking(): boolean { return !!this.current; }
    get pending(): boolean { return this.queue.length > 0; }

    getVoices() { return [NATIVE_VOICE]; }

    speak(u: NativeUtterance): void {
      this.queue.push(u);
      if (!this.current && !this.paused) this.next();
    }

    cancel(): void {
      const dropped = this.queue;
      this.queue = [];
      this.paused = false;
      if (this.current) {
        bridge.send({ type: "tts-stop" });
        this.settle("error", "interrupted", false);
      }
      for (const u of dropped) fire(u, "error", { utterance: u, error: "canceled", charIndex: 0, elapsedTime: 0 });
    }

    pause(): void {
      if (this.paused) return;
      this.paused = true;
      if (!this.current) return;
      bridge.send({ type: "tts-stop" });
      this.currentId = null; // late events from the stopped utterance are ignored
      fire(this.current, "pause", { utterance: this.current, charIndex: this.lastBoundary, elapsedTime: 0 });
    }

    resume(): void {
      if (!this.paused) return;
      this.paused = false;
      const u = this.current;
      if (!u) { this.next(); return; }
      // Android's TTS can't pause, so resume re-speaks from the last word.
      this.offset = this.lastBoundary;
      fire(u, "resume", { utterance: u, charIndex: this.offset, elapsedTime: 0 });
      this.say(u, u.text.slice(this.offset));
    }

    private next(): void {
      const u = this.queue.shift();
      if (!u) return;
      this.current = u;
      this.offset = 0;
      this.lastBoundary = 0;
      this.started = false;
      this.say(u, u.text);
    }

    private say(u: NativeUtterance, text: string): void {
      const id = nextId();
      this.currentId = id;
      if (!text.trim()) {
        // Nothing to say (e.g. resumed at the very end) — finish like a spoken one.
        queueMicrotask(() => { if (this.currentId === id) this.settle("end"); });
        return;
      }
      bridge.send({ type: "tts-speak", id, text, rate: u.rate, pitch: u.pitch });
    }

    private settle(kind: "end" | "error", error?: string, advance = true): void {
      const u = this.current;
      this.current = null;
      this.currentId = null;
      if (u) {
        // A reply too short to report its own start still gets one, so
        // start/end listeners stay paired. Not for a cancel or an error.
        if (!this.started && kind === "end") fire(u, "start", { utterance: u, charIndex: 0, elapsedTime: 0, name: "" });
        fire(u, kind, { utterance: u, charIndex: u.text.length, elapsedTime: 0, ...(error ? { error } : {}) });
      }
      this.started = false;
      if (advance && !this.paused) this.next();
    }
  }

  return { Utterance: NativeUtterance, synthesis: new NativeSynthesis() };
}

/** Point the global Web Speech names at the app. Called once by nativeShell. */
export function installNativeSpeech(bridge: NativeSpeechBridge): void {
  const w = window as unknown as Record<string, unknown>;
  const Recognition = createNativeRecognition(bridge);
  const { Utterance, synthesis } = createNativeSynthesis(bridge);
  for (const [name, value] of [
    ["SpeechRecognition", Recognition],
    ["webkitSpeechRecognition", Recognition],
    ["SpeechSynthesisUtterance", Utterance],
    ["speechSynthesis", synthesis],
  ] as const) {
    try {
      Object.defineProperty(window, name, { value, configurable: true, writable: true });
    } catch {
      try { w[name] = value; } catch { /* leave the browser's own */ }
    }
  }
}
