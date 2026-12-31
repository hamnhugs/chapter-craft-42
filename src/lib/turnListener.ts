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

import { isOnlyFiller, normalizeSpeech, wordsAfter } from "@/lib/turnEnd";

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
  /** The whole turn, or "" when nobody spoke. Once, unless `onMore` is given. */
  onDone: (text: string) => void;
  /** With this, the mic stays open after onDone until `cancel`. More words mean
   *  the turn was not over: onMore is called, and then onDone again with
   *  everything from the start. */
  onMore?: () => void;
  /** Stop waiting for a first word after this long (barge-in checks). */
  giveUpMs?: number;
  /** On-device recognition, where the browser has it. Asked at every open, so
   *  it can be given up on in the middle of a turn. */
  processLocally?: () => boolean;
  /** Words kept from a turn that had to close its mic halfway. */
  soFar?: string;
  /** A recogniser stopped answering and was replaced. */
  onStall?: (opened: boolean) => void;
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
  /** A voice is being heard whose words are not in yet. */
  hearing: () => boolean;
  /** The patience setting changed: time the pause now running again. */
  recheck: () => void;
  /** Everything heard in this turn, sent or not. "" for only "um". */
  text: () => string;
  /** Words have been heard and the wait after them is still running. */
  settling: () => boolean;
  /** Do not wait for quiet: the turn is over now. */
  flush: () => void;
}

/** The app reports a stretch of speech once its own pause has passed
 *  (VoiceEngine.kt minSilenceDuration), so that much quiet already happened. */
export const NATIVE_PAUSE_MS = 900;
/** App versions that never say "speech ended": a cough looks like speech that
 *  goes on forever. After this long, ask for whatever was heard. */
const NATIVE_STUCK_MS = 12_000;
/** A recogniser that dies this fast never really opened. */
const DEAD_SESSION_MS = 400;
/** A recogniser opened mid-turn needs this long before silence from it means
 *  anything: someone talking across the gap has not been heard yet. */
const REOPEN_MS = 1000;
/** It heard a voice start; its first words can take this long. */
const FIRST_WORDS_MS = 2500;
/** A timer this late means the page was stuck, and words may be queued behind
 *  it. Let them in before deciding the speaker has finished. */
const LATE_MS = 250;
const MAX_DEAD_SESSIONS = 3;
/** Android often refuses a recogniser opened the instant another closed, or
 *  closes it at once. Three tries in the same millisecond are one try. */
const DEAD_RETRY_MS = 300;
/** A browser is meant to end a silent recogniser itself. Sometimes it neither
 *  ends nor hears anything again, and shows as listening forever. */
const STALL_MS = 45_000;
/** Starting takes well under a second once the mic has been allowed. Before
 *  that the permission question may be on screen, so there is no limit. */
const START_MS = 6000;
let everOpened = false;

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
  let committed = o.soFar?.trim() || ""; // words from recognisers that have already closed
  let session = "";   // words from the open one
  let liveWords = false; // the last result still had unsettled words
  let speaking = false; // the app: a voice is going, words not in yet
  let lastWordAt = 0;
  let openedAt = 0;
  let dead = 0;
  let broken = false;
  let notBefore = 0; // no verdict before this, whatever the words say
  let sent: string | null = null; // what onDone was given, while the mic stays open
  let timer: ReturnType<typeof setTimeout> | null = null;
  let stall: ReturnType<typeof setTimeout> | null = null;
  let flushing = false; // the app was asked for its last words, to send at once

  const full = () => foldTranscript(committed, session, !!o.repeats);
  const clear = () => { if (timer) { clearTimeout(timer); timer = null; } };

  const release = () => {
    if (stall) { clearTimeout(stall); stall = null; }
    const r = rec;
    rec = null;
    if (!r) return;
    r.onstart = r.onresult = r.onerror = r.onend = r.onspeechstart = r.onspeechend = r.onaudiostart = r.onsoundstart = null;
    try { if (r.abort) r.abort(); else r.stop(); } catch { /* already closed */ }
  };

  const finish = () => {
    if (over) return;
    const text = full();
    clear();
    if (o.onMore && !broken && !isOnlyFiller(text)) {
      sent = text;
      o.onDone(text);
      return;
    }
    over = true;
    release();
    o.onDone(isOnlyFiller(text) ? "" : text);
  };

  /** Wait out the rest of the quiet this text needs, then send it. */
  const arm = () => {
    clear();
    if (over || sent !== null) return;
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
    const due = Math.max(lastWordAt + o.waitMs(text), notBefore, Date.now());
    timer = setTimeout(() => {
      if (Date.now() - due > LATE_MS) timer = setTimeout(finish, LATE_MS);
      else finish();
    }, due - Date.now());
  };

  /** Any sign of life from the recogniser puts this off. */
  const watch = (r: any, ms: number) => {
    if (stall) clearTimeout(stall);
    stall = setTimeout(() => {
      if (rec !== r || over) return;
      const opened = ms === STALL_MS;
      release();
      o.onStall?.(opened);
      closed(!opened);
    }, ms);
  };

  const open = () => {
    if (over || rec) return;
    session = "";
    liveWords = false;
    speaking = false;
    openedAt = Date.now();
    const r = new o.SR();
    rec = r;
    r.continuous = o.continuous !== false;
    r.interimResults = true;
    r.lang = "en-US";
    if (o.processLocally?.()) { try { r.processLocally = true; } catch { /* older Chrome */ } }

    const alive = () => { if (rec === r && !over) watch(r, STALL_MS); };
    r.onaudiostart = r.onsoundstart = alive;
    r.onstart = () => { if (rec !== r) return; everOpened = true; alive(); o.onOpen?.(); };
    r.onresult = (e: any) => {
      if (rec !== r || over) return;
      alive();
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
      const wasLive = liveWords;
      liveWords = !!live;
      session = foldTranscript(settled, live, !!o.repeats);
      const after = full();
      speaking = !!o.native && placeholder;
      // Re-punctuating the same words is not talking. Nor is the browser's
      // final version of a phrase it had already shown ("chapter two" becomes
      // "chapter 2"): it comes up to a second late, and counting it as speech
      // added that second to every pause.
      const tidied = wasLive && !live && !!before && !wordsAfter(after, before);
      if (!tidied && normalizeSpeech(after) !== normalizeSpeech(before)) {
        lastWordAt = Date.now() - (o.native ? NATIVE_PAUSE_MS : 0);
        dead = 0;
        notBefore = 0;
      }
      if (sent !== null) {
        // Already sent. The recogniser tidying up its last words is not
        // someone carrying on; new ones are.
        if (!wordsAfter(after, sent)) return;
        sent = null;
        o.onMore?.();
        if (over) return;
      }
      o.onText?.(after);
      arm();
    };
    // The app only (new versions): the voice stopped, words or not.
    if (o.native) {
      r.onspeechend = () => {
        alive();
        if (rec !== r || over || !speaking) return;
        speaking = false;
        arm();
      };
    } else {
      r.onspeechstart = () => {
        alive();
        if (rec !== r || over || session || !committed) return;
        notBefore = Date.now() + FIRST_WORDS_MS;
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
      release();
      closed(!session && Date.now() - openedAt < DEAD_SESSION_MS);
    };
    if (everOpened) watch(r, START_MS);
    try { r.start(); } catch {
      // No session began, so no event will ever come from this one.
      setTimeout(() => { if (rec === r && !over) { release(); closed(true); } }, 0);
    }
  };

  /** The recogniser is gone. `died`: it never really listened. */
  const closed = (died: boolean) => {
    committed = full();
    session = "";
    speaking = false;
    dead = died ? dead + 1 : 0;
    const giveUp = broken || dead >= MAX_DEAD_SESSIONS;
    if (sent !== null) { if (giveUp) over = true; else reopen(); return; }
    // Nothing said: the caller decides whether to listen again.
    if (!committed || giveUp) { broken = true; finish(); return; }
    if (flushing) { flushing = false; finish(); if (!over) reopen(); return; }
    // Mid-turn: carry on behind the browser's back.
    notBefore = Math.max(notBefore, Date.now() + dead * DEAD_RETRY_MS + REOPEN_MS);
    reopen();
    arm();
  };

  const reopen = () => { if (dead) setTimeout(open, dead * DEAD_RETRY_MS); else open(); };

  open();
  if (committed) { // kept words: nobody has had a chance to add to them yet
    lastWordAt = Date.now();
    notBefore = Date.now() + FIRST_WORDS_MS;
    o.onText?.(committed);
    arm();
  }
  if (o.giveUpMs) {
    setTimeout(() => { if (!over && !full() && !speaking) finish(); }, o.giveUpMs);
  }

  return {
    cancel: () => { if (over) return; over = true; clear(); release(); },
    hearing: () => !over && speaking,
    recheck: () => { if (timer) arm(); },
    text: () => (isOnlyFiller(full()) ? "" : full()),
    settling: () => !over && sent === null && !isOnlyFiller(full()),
    flush: () => {
      if (over || sent !== null) return;
      if (speaking && rec) { // the app: its words come when it is told to stop
        flushing = true;
        speaking = false;
        try { rec.stop(); } catch { flushing = false; }
        arm();
      } else if (!isOnlyFiller(full())) finish();
    },
  };
}
