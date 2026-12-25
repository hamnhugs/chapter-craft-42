// One spoken turn, however many breaths it takes.
//
// Wraps SpeechRecognition so that a turn ends when the SPEAKER is finished
// (lib/turnEnd.ts), not when the browser closes a recogniser. The browser may
// close it at any pause; the words are kept, a new one is opened behind it,
// and only enough quiet after the last word sends the turn.
//
// Engine differences handled here, so useHandsFree need not know them:
//   • Desktop Chrome: `continuous` keeps one recogniser open across pauses.
//   • Android Chrome: closes on its own schedule even when continuous, and
//     re-sends the whole phrase so far as if it were new. Repeats are folded.
//   • iOS Safari: `continuous` is unreliable, so sessions are chained.
//   • The BookWorm app: no live words, only "speech started" and then the
//     finished text of each stretch, ~0.9 s after the voice stopped.

import { isOnlyFiller, normalizeSpeech } from "@/lib/turnEnd";

export interface TurnListenerOpts {
  /** The SpeechRecognition constructor. */
  SR: new () => any;
  /** Quiet needed after `text` before it is sent. Asked again on every word. */
  waitMs: (text: string) => number;
  onOpen?: () => void;
  /** Everything heard so far, live. "" when only noise was heard. */
  onText?: (text: string) => void;
  /** Permission or engine trouble worth telling someone about. */
  onError?: (error: string) => void;
  /** Exactly once: the whole turn, or "" when nobody spoke. */
  onDone: (text: string) => void;
  /** Stop waiting for a first word after this long (barge-in checks). */
  giveUpMs?: number;
  /** On-device recognition, where the browser has it. */
  processLocally?: boolean;
  /** Android Chrome re-sends the whole phrase as new results. */
  repeats?: boolean;
  /** False where `continuous` cannot be trusted (iOS). */
  continuous?: boolean;
  /** The BookWorm app's recogniser: see the header. */
  native?: boolean;
}

export interface TurnListener {
  /** Close the mic and drop the turn. onDone is not called. */
  cancel: () => void;
}

/** The app reports a stretch of speech once its own pause has passed
 *  (VoiceEngine.kt minSilenceDuration), so that much quiet already happened. */
export const NATIVE_PAUSE_MS = 900;
/** App versions that never say "speech ended": a cough looks like speech that
 *  goes on forever. After this long, ask for whatever was heard. */
const NATIVE_STUCK_MS = 12_000;
/** A recogniser that dies this fast never really opened. */
const DEAD_SESSION_MS = 400;
const MAX_DEAD_SESSIONS = 3;

const join = (a: string, b: string) => `${a} ${b}`.replace(/\s+/g, " ").trim();

/** Add `next` to `soFar`. With `repeats`, text that starts with everything
 *  heard so far replaces it, and text already heard adds nothing. */
export function foldTranscript(soFar: string, next: string, repeats: boolean): string {
  if (!next.trim()) return soFar.trim();
  if (repeats && soFar) {
    const a = normalizeSpeech(soFar);
    const b = normalizeSpeech(next);
    if (b === a || b.startsWith(`${a} `)) return next.trim();
    // A shorter re-send of the same phrase. One word is not evidence: people
    // do say "no no".
    if (b.includes(" ") && (a === b || a.startsWith(`${b} `))) return soFar.trim();
  }
  return join(soFar, next);
}

export function listenForTurn(o: TurnListenerOpts): TurnListener {
  let rec: any = null;
  let over = false;
  let committed = ""; // words from recognisers that have already closed
  let session = "";   // words from the open one
  let speaking = false; // the app: a voice is going, words not in yet
  let lastWordAt = 0;
  let openedAt = 0;
  let dead = 0;
  let broken = false;
  let timer: ReturnType<typeof setTimeout> | null = null;

  const full = () => foldTranscript(committed, session, !!o.repeats);
  const clear = () => { if (timer) { clearTimeout(timer); timer = null; } };

  const release = () => {
    const r = rec;
    rec = null;
    if (!r) return;
    r.onstart = r.onresult = r.onerror = r.onend = r.onspeechend = null;
    try { if (r.abort) r.abort(); else r.stop(); } catch { /* already closed */ }
  };

  const finish = () => {
    if (over) return;
    const text = full();
    over = true;
    clear();
    release();
    o.onDone(isOnlyFiller(text) ? "" : text);
  };

  /** Wait out the rest of the quiet this text needs, then send it. */
  const arm = () => {
    clear();
    if (over) return;
    if (speaking) {
      timer = setTimeout(() => {
        // `stop` makes the app transcribe what it has; onend picks it up.
        speaking = false;
        lastWordAt = Date.now();
        try { rec?.stop(); } catch { /* no-op */ }
        arm();
      }, NATIVE_STUCK_MS);
      return;
    }
    const text = full();
    if (!text) return;
    timer = setTimeout(finish, Math.max(0, lastWordAt + o.waitMs(text) - Date.now()));
  };

  const open = () => {
    if (over) return;
    session = "";
    speaking = false;
    openedAt = Date.now();
    const r = new o.SR();
    rec = r;
    r.continuous = o.continuous !== false;
    r.interimResults = true;
    r.lang = "en-US";
    if (o.processLocally) { try { r.processLocally = true; } catch { /* older Chrome */ } }

    r.onstart = () => { if (rec === r) o.onOpen?.(); };
    r.onresult = (e: any) => {
      if (rec !== r || over) return;
      let settled = "";
      let live = "";
      let placeholder = false;
      for (let i = 0; i < e.results.length; i++) {
        const alt = e.results[i][0];
        const t = String(alt?.transcript || "").trim();
        if (!t) continue;
        if (t === "…") { placeholder = true; continue; }
        // Android marks its re-sent guesses final with zero confidence. They
        // are not settled: the next one replaces them.
        if (e.results[i].isFinal && !(o.repeats && alt.confidence === 0)) settled = foldTranscript(settled, t, !!o.repeats);
        else live = foldTranscript(live, t, !!o.repeats);
      }
      const before = full();
      session = foldTranscript(settled, live, !!o.repeats);
      const after = full();
      speaking = !!o.native && placeholder;
      // Re-punctuating the same words is not talking.
      if (normalizeSpeech(after) !== normalizeSpeech(before)) {
        lastWordAt = Date.now() - (o.native ? NATIVE_PAUSE_MS : 0);
        dead = 0;
      }
      o.onText?.(after);
      arm();
    };
    // The app only (new versions): the voice stopped, words or not.
    if (o.native) {
      r.onspeechend = () => {
        if (rec !== r || over || !speaking) return;
        speaking = false;
        arm();
      };
    }
    r.onerror = (e: any) => {
      const error = String(e?.error || "unknown");
      if (error === "no-speech" || error === "aborted") return;
      broken = true; // reopening would fail the same way
      o.onError?.(error);
    };
    r.onend = () => {
      if (rec !== r || over) return;
      rec = null;
      committed = full();
      session = "";
      speaking = false;
      dead = Date.now() - openedAt < DEAD_SESSION_MS ? dead + 1 : 0;
      // Nothing said: the caller decides whether to listen again.
      if (!committed || broken || dead >= MAX_DEAD_SESSIONS) { finish(); return; }
      open(); // mid-turn: carry on behind the browser's back
      arm();
    };
    try { r.start(); } catch { /* onend, or the caller's next attempt */ }
  };

  open();
  if (o.giveUpMs) {
    setTimeout(() => { if (!over && !full() && !speaking) finish(); }, o.giveUpMs);
  }

  return {
    cancel: () => { if (over) return; over = true; clear(); release(); },
  };
}
