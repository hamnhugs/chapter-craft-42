import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import type { SpeakEndReason, SpeechStream } from "@/hooks/useReadAloud";
import { whoSpoke, type PauseWhy } from "@/lib/whoSpoke";
import { isStopHandsFreeCommand, HANDS_FREE_OFF_NOTICE } from "@/lib/handsFreeStop";
import { holdReloads } from "@/lib/lazyFresh";
import { isNativeShell, nativeBarge, nativeHandsFree, onNative, sendNative, wakePhraseEnabled } from "@/lib/nativeShell";
import { listenForTurn, type TurnListener } from "@/lib/turnListener";
import { guessTurn, turnWaitMs, wordsAfter } from "@/lib/turnEnd";
import { isCancel, type Companion } from "@/lib/companion";
import { voiceLog } from "@/lib/voiceLog";
import { voicePrefs } from "@/lib/voicePrefs";
import { checkMic, sayMicRefused, type MicAnswer, type MicCheck } from "@/lib/handsFreeMic";
import { appAudioBusy, onAppAudio } from "@/lib/appAudio";
import { playSound, warmSounds } from "@/lib/sounds";

// Hands-free voice conversation, modeled as an explicit finite-state machine.
//
//   idle → listening → thinking → speaking → (cooldown) → listening …
//
// Design rules (each one exists because its absence was a shipped bug):
//   • EVENT-DRIVEN, NEVER ESTIMATED: the speaking→listening transition fires
//     only when the TTS layer settles its onDone callback — real playout
//     events, backed by useReadAloud's stall watchdog. There is no duration
//     timer: the old min(90s, 4s + len×90ms) guess expired before long
//     replies finished, opening the mic over live audio (the assistant then
//     transcribed itself — Chrome's echo cancellation does NOT cover the
//     page's own playback, and Web Speech recognition has none we control).
//   • HARD MIC GATING: the recognizer refuses to open while ANY app audio is
//     audible (isAudioActive covers live TTS sessions, a busy speechSynthesis
//     engine — incl. the PDF reader — and unpaused audio elements), deferring
//     in 300ms steps with a 20s safety valve. Transcripts arriving outside
//     the listening state are discarded as a backstop.
//   • A PAUSE IS NOT THE END: the browser closing a recogniser used to end the
//     turn, so a breath mid-sentence was sent as a message. lib/turnListener
//     keeps the words across recognisers and lib/turnEnd decides, from the
//     words, how much quiet means "finished".
//   • SENDING IS NOT DEAF: no rule about pauses is right every time, and a turn
//     sent too early used to close the mic on the rest of the sentence. The mic
//     now stays open for a few seconds of "thinking"; carry on talking and the
//     message is taken back and sent again whole. Each time that happens the
//     session waits longer, because it has just met a slower speaker.
//   • NOTHING HEARD IS DROPPED: closing the mic always goes through a step that
//     asks what it had heard. After those few seconds it stays open for as long
//     as the reply takes; what is said then is the NEXT message (queuedRef). A
//     hidden page or a sound in the app sends a whole sentence at once and keeps
//     half of one for later (heldRef). Switching off hands the words back
//     (onLeftover). docs/hands-free-send/README.md.
//   • IT OUTLIVES THE CHAT SCREEN: the session belongs to VoiceProvider
//     (context/VoiceContext.tsx), above the tabs. It used to live in ChatPanel,
//     so the AI opening a notebook unmounted it and killed the conversation.
//   • Toggling hands-free OFF closes the MIC, not the voice (the
//     Gemini/ChatGPT convention) — an in-flight reply keeps playing and is
//     never replayed; the speaker button / Read Aloud toggle silence it.
//
// ENDING BY VOICE: saying "stop hands-free" / "stop listening" closes the
// session on the spot (matched on the device — see lib/handsFreeStop.ts —
// so it needs no model and no connection), with a spoken notice. A looser
// request reaches the model, which ends the session through `endSession`
// (the change_modes chat tool): the mic stays closed once its goodbye has
// finished playing.
//
// BARGE-IN (always on in a browser): a Silero VAD (lazy-loaded from CDN)
// listens during playback. On suspected speech the voice FADES DOWN over a
// quarter of a second, the way a person trails off when talked over, then
// pauses in place and the mic opens to VERIFY: a real utterance commits the
// interruption and becomes the next turn; silence or a cough RESUMES playback
// from the pause point and fades back up (detect → verify → recover, per the
// barge-in literature — never restart). Where the voice can't fade (the
// browser's own voice) it pauses at once.
// The VAD mic stream requests Chrome 141's echoCancellationMode "all" so the
// assistant's own speaker output stops self-triggering it.
//
// INSIDE THE ANDROID APP (lib/nativeShell.ts) the same machine runs, but the
// recognizer is the app's (window.SpeechRecognition is swapped for it before
// this module loads) and the app's microphone service is told when a session
// starts and ends. That service is what keeps hands-free alive with the
// screen OFF, so there the session neither holds a wake lock nor closes the
// mic when the page is hidden — both exist only because Chrome kills
// recognition in a hidden tab. Barge-in there comes from the app: the page's
// VAD would need a second getUserMedia stream on a mic the app already owns,
// so the app's service runs its own (stricter) VAD while the reply plays and
// says "barge" (app 4.9 and later; older apps stay turn-based).

const SR: any =
  typeof window !== "undefined"
    ? (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition
    : null;

/** With the wake phrase on, the way back is to say it: the screen may be off. */
const offNotice = (text: string) =>
  isNativeShell && wakePhraseEnabled() ? text.replace("Tap the mic", "Say the phrase") : text;

export type HandsFreeState = "idle" | "listening" | "thinking" | "speaking";

interface UseHandsFreeOpts {
  /** Send a user utterance to the model; resolves with the assistant reply.
   *  `ctl.endSession()` ends hands-free once that reply has been spoken —
   *  how the model honours "that's all, stop listening". */
  onUtterance: (text: string, ctl: { endSession: () => void; onSpeakable?: (soFar: string) => void }) => Promise<string>;
  /** Obey a command on the spot ("switch to the chat tab"). Returns what to
   *  say ("" for nothing), or null when it is a message for the model.
   *  `isCommand` is the same test without doing anything. */
  localCommand?: (text: string) => string | null;
  isCommand?: (text: string) => boolean;
  /** The person carried on after `onUtterance` was called: stop that turn.
   *  True = it is gone, send the whole message again; false = it had already
   *  done something, so it stays and only the rest is sent. */
  takeBack?: () => boolean;
  /** Hands-free was switched off with these words heard and not sent. */
  onLeftover?: (text: string) => void;
  /** Speak the reply; onDone settles exactly once on every terminal path. */
  speak: (text: string, opts?: { passing?: boolean; onDone?: (r: { reason: SpeakEndReason }) => void }) => void;
  /** Speak a reply while it is still streaming in (useReadAloud.speakStream).
   *  Without it, the reply is spoken once it is whole, as before. */
  speakStream?: (opts?: { onDone?: (r: { reason: SpeakEndReason }) => void }) => SpeechStream;
  /** Someone to talk while a turn is worked out (lib/companion.ts). Null: off. */
  company?: (asked: string) => Companion | null;
  /** True while a model is really working on a spoken turn. */
  working?: () => boolean;
  /** Give up the turn in progress; what it already did stays. */
  cancelTurn?: () => void;
  /** The reply has been heard: all of it, or only the first part (0 to 1). */
  onHeard?: (part: number) => void;
  /** Stop any in-flight speech (settles its session "stopped"). */
  stopSpeaking: () => void;
  /** Pause playback in place — enables verify-and-resume barge-in. */
  pauseSpeaking?: () => void;
  /** Resume playback paused by pauseSpeaking. */
  resumeSpeaking?: () => void;
  /** Fade the voice to a level (0..1) over some ms, still playing. False
   *  where it can't fade (then barge-in pauses at once, as before). */
  duckSpeaking?: (level: number, ms: number) => boolean;
  /** True while any app audio could be audible — gates the mic. */
  isAudioActive?: () => boolean;
  /** Enable interrupting the assistant mid-sentence (needs VAD). */
  bargeIn?: boolean;
}

const POST_TTS_COOLDOWN_MS = 700; // speaker-tail guard after REAL audio end (industry band 0.4–1s)
const BARGE_GRACE_MS = 900;       // ignore the assistant's opening words so they don't self-trigger
const LISTEN_RETRY_MS = 300;      // re-check interval while audio is still audible
const LISTEN_DEFER_MAX_MS = 20000; // safety valve: never defer the mic forever
const COMMAND_WAIT_MS = 700;      // "stop hands-free", "go to chat": whole as said, so barely wait
const DEAD_MIC_RETRY_MS = 900;    // a recogniser that closed at once: don't hammer it (Android beeps each time)
const CARRY_ON_MS = 4000;         // after a send, how long the mic stays open for the rest of the sentence
const LEARN_STEP = 1.3;           // carried on after a send: wait this much longer from now on…
const LEARN_MAX = 2;              // …up to this
const VERIFY_GIVE_UP_MS = 4000;   // barge-in: no words by now = a cough, carry on talking
const DUCK_LEVEL = 0.2;           // barge-in: the voice fades to this under someone's first words…
const DUCK_MS = 250;              // …over this long, then holds while it checks they are really talking
const UNDUCK_MS = 350;            // a cough after all: back up to full, this gently
const RELOAD_AFTER_MS = 15_000;   // let the goodbye finish before a waiting reload
const TALKING_MAX_MS = 10_000;    // a reply waits this long at most for someone still talking
const HELD_MAX_MS = 5 * 60_000;   // half a sentence kept longer than this is no longer being said
const WORKING_FIRST_MS = 3500;    // a reply this late gets a soft "still working"…
const WORKING_COMPANY_MS = 5500;  // …later with the second voice: it has just spoken
const WORKING_MAX_MS = 12_000;    // …then less and less often, up to this
const TROUBLE_MS = 260;           // the trouble sound, before the sentence about it
// The second voice. Waits past 4 s are what spoil a conversation, and a word
// before then shortens them (arXiv 2507.22352). A finished question is answered
// to sooner; one that may go on gets the whole carry-on window first.
const COMPANY_FIRST_MS = 1600;
const COMPANY_UNSURE_MS = 2200;    // most requests: what follows is still heard once the line is over
const COMPANY_CALL_MS = 500;      // a turn taken back at once costs no extra call
const COMPANY_GAPS_MS = [9000, 12_000, 16_000, 22_000, 30_000]; // quiet before each update: further apart, as too much chatter is worse than none
const SILENCE_STOP_MS = 5 * 60_000;
const PAUSED_STOP_MS = 30 * 60_000; // paused for lunch with someone: much later, but not all day
// A reply that streams in fast is not spoken over a sentence that may still be
// going on: a turn that doesn't read as finished gets this long, from the
// send, for its speaker to carry on (the mic is still open for it).
const STREAM_HOLD_MS = 1200; // hands-free ends itself after this much total quiet

const UA = typeof navigator !== "undefined" ? navigator.userAgent : "";
const IS_ANDROID_WEB = /android/i.test(UA) && !isNativeShell;
const IS_IOS = /iphone|ipad|ipod/i.test(UA) || (/Macintosh/.test(UA) && navigator.maxTouchPoints > 1);

// Lazy-loaded VAD (only when barge-in is enabled) — kept off the main bundle.
const VAD_BASE = "https://cdn.jsdelivr.net/npm/@ricky0123/vad-web@0.0.22/dist/";
const ORT_BASE = "https://cdn.jsdelivr.net/npm/onnxruntime-web@1.19.2/dist/";
let vadLoadPromise: Promise<any> | null = null;

function loadScript(src: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const existing = document.querySelector(`script[src="${src}"]`);
    if (existing) { resolve(); return; }
    const s = document.createElement("script");
    s.src = src;
    s.async = true;
    s.onload = () => resolve();
    s.onerror = () => reject(new Error(`Failed to load ${src}`));
    document.head.appendChild(s);
  });
}

async function loadVad(): Promise<any> {
  if ((window as any).vad) return (window as any).vad;
  if (!vadLoadPromise) {
    vadLoadPromise = (async () => {
      await loadScript(`${ORT_BASE}ort.js`);
      await loadScript(`${VAD_BASE}bundle.min.js`);
      return (window as any).vad;
    })().catch((e) => { vadLoadPromise = null; throw e; });
  }
  return vadLoadPromise;
}

// Chrome 139+ on-device recognition: lower latency, no server socket to drop
// when the tab backgrounds. Probed once; used only when the language pack is
// already available (we never trigger a download).
let localAsrAvailable = false;
let localAsrProbed = false;
async function probeLocalAsr(): Promise<void> {
  if (localAsrProbed) return;
  localAsrProbed = true;
  try {
    if (SR && typeof SR.available === "function") {
      const status = await SR.available({ langs: ["en-US"], processLocally: true });
      localAsrAvailable = status === "available";
    }
  } catch {
    localAsrAvailable = false;
  }
}

export interface HandsFreeController {
  supported: boolean;
  active: boolean;
  state: HandsFreeState;
  interim: string;
  start: () => void;
  /** Start in the middle of a reply (Chat was asked to): the mic is checked at
   *  once, but listening waits until `release` hands over what to say first. */
  startHeld: () => Promise<MicAnswer | "unsupported">;
  release: (say: string) => void;
  stop: () => void;
  toggle: () => void;
  /** Send what has been heard, without waiting for quiet. */
  sendNow: () => void;
  /** Thinking, with the mic open: they can add to it, or call it off. */
  listeningIn: boolean;
  /** What the second voice is saying right now. */
  saying: string | null;
  /** Still on, but leaving them alone: they tapped, or are talking to someone. */
  paused: PauseWhy | null;
  pause: (why?: PauseWhy) => void;
  resume: () => void;
  /** Words that were left out as someone else's were theirs: take them. */
  itWasMe: () => void;
}

export function useHandsFree(opts: UseHandsFreeOpts): HandsFreeController {
  // In the app, the app's own mic service hears someone talking over the
  // reply (it owns the mic, so the page's VAD can't): from app 4.9 on.
  const bargeIn = !!opts.bargeIn && (!isNativeShell || nativeBarge());
  const supported = !!SR;
  const [active, setActive] = useState(false);
  const [state, setState] = useState<HandsFreeState>("idle");
  const [interim, setInterim] = useState("");
  const [listeningIn, setListeningIn] = useState(false);
  const [saying, setSaying] = useState<string | null>(null);
  const [paused, setPaused] = useState<PauseWhy | null>(null);
  const pausedRef = useRef<PauseWhy | null>(null);
  /** The pause caught a reply in the middle: resume says the rest. */
  const pausedSpeechRef = useRef(false);

  const recRef = useRef<TurnListener | null>(null);
  const activeRef = useRef(false);
  const busyRef = useRef(false); // true while thinking or speaking (recognizer must stay closed)
  // Session generation: bumped by stopAll. A turn captured under an older
  // generation must never speak, reschedule, or touch shared state — without
  // this, toggling hands-free off during "thinking" and back on would let the
  // stale turn's reply speak over the new session's open mic.
  const generationRef = useRef(0);
  const stateRef = useRef<HandsFreeState>("idle");
  const wakeLockRef = useRef<any>(null);
  const cooldownRef = useRef<number | null>(null);
  const deferralStartRef = useRef(0);
  const verifyingRef = useRef(false);
  /** Counts turns. A turn that finds it has moved on was taken back. */
  const turnRef = useRef(0);
  /** What the turn in progress was sent as, while the mic is still open. */
  const sentRef = useRef<string | null>(null);
  const carryOnRef = useRef<number | null>(null);
  /** All the open mic had heard at the last send, and the part of it that is
   *  in messages which stay although their speaker carried on. */
  const fullRef = useRef("");
  const keptRef = useRef<string | null>(null);
  const learnedRef = useRef(1);
  /** Past the carry-on seconds: what the open mic hears is the next message. */
  const queueingRef = useRef(false);
  const queuedRef = useRef("");
  /** The turn's company: a line being said, and words being looked at. */
  const companyRef = useRef<{ line: Promise<void> | null; aside: Promise<void> | null; over: boolean; hear: (said: string) => void } | null>(null);
  /** Half a sentence, from a mic that had to close (page hidden, sound). */
  const heldRef = useRef<{ text: string; at: number } | null>(null);
  /** A session started mid-reply (startHeld): its mic check, and the way on. */
  const micCheckRef = useRef<MicCheck | null>(null);
  const releaseRef = useRef<((say: string) => void) | null>(null);
  // Silence watchdog: with the wake lock holding the screen on, a forgotten
  // session in a pocket would burn battery for hours. After SILENCE_STOP_MS
  // with no speech in either direction the session ends itself — with a
  // spoken notice, since the user may not be looking.
  const lastActivityRef = useRef(0);
  // A new build must not reload the page under a conversation. Said to the
  // Android app with the screen off, the wake phrase brings the page back into
  // view, which is exactly when it looks for one (lazyFresh's refreshOnReturn).
  const releaseReloadsRef = useRef<(() => void) | null>(null);
  const silenceTimerRef = useRef<number | null>(null);

  // Latest caller-provided functions — recognizer/VAD callbacks always call
  // the current ones without threading dependency arrays everywhere.
  const optsRef = useRef(opts);
  useEffect(() => { optsRef.current = opts; });

  // Barge-in (VAD) state.
  const bargeInRef = useRef(bargeIn);
  const vadRef = useRef<any>(null);
  const vadInitingRef = useRef(false);
  const bargeCallbackRef = useRef<(() => void) | null>(null);

  // Latest-value refs so recognizer callbacks always call the current fns.
  const startListeningRef = useRef<() => void>(() => {});
  const scheduleListenRef = useRef<(delayMs: number) => void>(() => {});
  const handleUtteranceRef = useRef<(t: string, given?: Promise<string>) => void>(() => {});
  const startRef = useRef<() => void>(() => {});
  const stopAllRef = useRef<() => void>(() => {});
  const openRecognizerRef = useRef<(onText: (text: string) => void, giveUpMs?: number, onMore?: () => void, soFar?: string) => boolean>(() => false);

  const setFsm = useCallback((s: HandsFreeState) => {
    stateRef.current = s;
    if (isNativeShell && activeRef.current) nativeHandsFree.state(pausedRef.current ? "paused" : s); // the app's notification line
    if (s !== "listening" && s !== "idle") lastActivityRef.current = Date.now();
    setState(s);
  }, []);

  const teardownRecognition = useCallback(() => {
    if (carryOnRef.current) { window.clearTimeout(carryOnRef.current); carryOnRef.current = null; }
    sentRef.current = null;
    queueingRef.current = false;
    setListeningIn(false);
    recRef.current?.cancel();
    recRef.current = null;
  }, []);

  /** Keep words for the next message. With company, earlier ones were already
   *  taken out of what the mic shows, so these come after them. */
  const keepForNext = useCallback((rest: string) => {
    queuedRef.current = companyRef.current ? [queuedRef.current, rest].filter(Boolean).join(" ") : rest;
  }, []);

  /** What the open mic has heard that is in no message yet. */
  const unsent = useCallback((): string => {
    const text = recRef.current?.text() ?? "";
    const already = sentRef.current !== null ? fullRef.current : keptRef.current;
    return text && already ? wordsAfter(text, already) : text;
  }, []);

  /** Close the mic because something other than the speaker says so (the page
   *  is hidden, a sound starts), without losing what it had heard. */
  const closeMic = useCallback((why: string) => {
    const rest = unsent();
    teardownRecognition();
    setInterim("");
    if (!rest) return;
    if (busyRef.current) { keepForNext(rest); voiceLog("kept for the next message", why, rest); return; }
    if (guessTurn(rest) === "unfinished") {
      heldRef.current = { text: rest, at: Date.now() };
      voiceLog("half a sentence kept", why, rest);
    } else {
      voiceLog("sent early", why, rest);
      handleUtteranceRef.current(rest);
    }
  }, [teardownRecognition, unsent, keepForNext]);

  // ---- Barge-in VAD lifecycle -------------------------------------------
  const destroyVad = useCallback(() => {
    bargeCallbackRef.current = null;
    const inst = vadRef.current;
    vadRef.current = null;
    if (inst) {
      try { inst.pause(); } catch { /* no-op */ }
      try { inst.destroy?.(); } catch { /* no-op */ }
    }
  }, []);

  const initVad = useCallback(async () => {
    if (vadRef.current || vadInitingRef.current) return;
    if (isNativeShell) {
      // The app's "barge" stands in for the VAD's onSpeechStart.
      const off = onNative("barge", () => { bargeCallbackRef.current?.(); });
      vadRef.current = { start() {}, pause() { off(); }, destroy() { off(); } };
      return;
    }
    vadInitingRef.current = true;
    try {
      const vad = await loadVad();
      if (!vad?.MicVAD) throw new Error("VAD library unavailable");
      if (!activeRef.current || !bargeInRef.current) return;
      const inst = await vad.MicVAD.new({
        baseAssetPath: VAD_BASE,
        onnxWASMBasePath: ORT_BASE,
        // Tuned high to bias toward the user's direct (louder/clearer) voice
        // over the echo-cancelled residual of the assistant's own playback.
        // Headphones remain the most reliable option on open speakers.
        positiveSpeechThreshold: 0.92,
        negativeSpeechThreshold: 0.7,
        minSpeechFrames: 10,
        redemptionFrames: 10,
        additionalAudioConstraints: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
          // Chrome 141+: also cancel the page's OWN playback from the mic
          // signal (default Chrome AEC only covers remote WebRTC audio).
          // Unknown constraint members are ignored by older browsers.
          echoCancellationMode: "all",
        } as any,
        onSpeechStart: () => { bargeCallbackRef.current?.(); },
      });
      if (!activeRef.current || !bargeInRef.current) { try { inst.destroy?.(); } catch { /* no-op */ } return; }
      vadRef.current = inst;
      inst.start();
    } catch (e) {
      console.warn("Barge-in VAD failed to initialize:", e);
      toast.error("Barge-in is unavailable — continuing turn-based.");
    } finally {
      vadInitingRef.current = false;
    }
  }, []);

  // ---- Recognition ------------------------------------------------------
  /** Listen for one turn; `onText` receives all of it ("" when nobody spoke)
   *  once the speaker is finished. Used for normal listening AND barge-in
   *  verification. */
  const openRecognizer = useCallback((onText: (text: string) => void, giveUpMs?: number, onMore?: () => void, soFar?: string): boolean => {
    if (!SR || recRef.current) return false;
    setInterim("");
    /** The words that are new: all of them, or those after the message sent. */
    const fresh = (text: string) => (queueingRef.current ? wordsAfter(text, fullRef.current) : text);
    const listener = listenForTurn({
      SR,
      waitMs: (all) => {
        const text = fresh(all);
        return isStopHandsFreeCommand(text) || optsRef.current.isCommand?.(text)
          ? COMMAND_WAIT_MS
          : turnWaitMs(text, voicePrefs.get().patience, learnedRef.current);
      },
      processLocally: () => localAsrAvailable,
      soFar,
      onStall: (opened) => {
        voiceLog("recogniser stopped answering, replaced", opened ? "silent" : "never opened");
        localAsrAvailable = false; // if it was the on-device one, use the other
      },
      repeats: IS_ANDROID_WEB,
      continuous: !IS_IOS,
      native: isNativeShell,
      giveUpMs,
      // Reopened behind a turn already sent: still "thinking" to the person.
      onOpen: () => {
        if (sentRef.current !== null) return;
        // "Your turn", when the mic really is open. Not for a recogniser that
        // is only replaced, and not on Android's browser, which beeps itself.
        if (stateRef.current !== "listening" && !IS_ANDROID_WEB && !pausedRef.current) playSound("open");
        setFsm("listening");
      },
      onMore,
      onText: (text) => {
        lastActivityRef.current = Date.now();
        warmSounds();
        setInterim(fresh(text));
      },
      onError: (error) => {
        voiceLog("mic error", error);
        // The on-device engine can say it is ready and then refuse. The usual
        // one still works, and the listener is about to be opened again.
        if (localAsrAvailable && error !== "not-allowed" && error !== "audio-capture") {
          localAsrAvailable = false;
          return;
        }
        if (error === "audio-capture") return; // the mic is briefly elsewhere; retried
        if (error === "not-allowed" || error === "service-not-allowed") {
          stopAllRef.current();
          void sayMicRefused(() => startRef.current());
        } else toast.error(`Mic error: ${error}`);
      },
      onDone: (text) => {
        if (!text || !onMore) recRef.current = null;
        setInterim("");
        onText(text);
      },
    });
    recRef.current = listener;
    return true;
  }, [setFsm]);

  // ---- Listening --------------------------------------------------------
  // NOTE: the audio-audible hard gate lives in scheduleListen's attempt loop —
  // the ONLY caller of this function — so its 20s valve can actually open the
  // mic. (A duplicate gate here would re-enter scheduleListen, which resets
  // the valve clock, and the two would recurse forever — permanently muting
  // the session whenever a foreign speechSynthesis engine wedges.)
  const startListening = useCallback(() => {
    if (!activeRef.current || busyRef.current || !SR) return;
    if (recRef.current) return; // already listening (or a verifier is closing)
    const openedAt = Date.now();
    keptRef.current = null;
    const held = heldRef.current;
    heldRef.current = null;
    const soFar = held && openedAt - held.at < HELD_MAX_MS ? held.text : undefined;
    if (held && !soFar) optsRef.current.onLeftover?.(held.text);
    openRecognizer((text) => {
      if (!activeRef.current) { setFsm("idle"); return; }
      if (text && busyRef.current && queueingRef.current) {
        // Said while the reply is being worked out: the next message, unless
        // it is "stop hands-free", which never waits.
        const rest = wordsAfter(text, fullRef.current);
        if (isStopHandsFreeCommand(rest)) { handleUtteranceRef.current(rest); return; }
        if (companyRef.current) {
          fullRef.current = text; // dealt with: what follows is new
          companyRef.current.hear(rest);
          return;
        }
        queuedRef.current = rest;
        setInterim(rest);
        voiceLog("heard while thinking, sent next", "", rest);
        return;
      }
      if (text) {
        // Carried on after a turn that could not be taken back: only the rest.
        fullRef.current = text;
        handleUtteranceRef.current((keptRef.current && wordsAfter(text, keptRef.current)) || text);
      } else if (!busyRef.current) scheduleListenRef.current(Date.now() - openedAt < 400 ? DEAD_MIC_RETRY_MS : 0); // no speech — keep listening
    }, undefined, () => {
      if (queueingRef.current) return; // the next message: this turn goes on
      // More words, just after a send: the sentence was not over.
      if (carryOnRef.current) { window.clearTimeout(carryOnRef.current); carryOnRef.current = null; }
      turnRef.current += 1; // the turn in progress must not speak
      learnedRef.current = Math.min(LEARN_MAX, learnedRef.current * LEARN_STEP);
      if (!optsRef.current.takeBack?.()) keptRef.current = fullRef.current;
      sentRef.current = null;
      busyRef.current = false;
      setFsm("listening");
    }, soFar);
  }, [openRecognizer, setFsm]);

  /** Open the mic after `delayMs`, deferring in LISTEN_RETRY_MS steps while
   *  audio is still audible (20s valve so a wedged foreign engine can't mute
   *  the session forever) or while a recognizer is still closing. */
  const scheduleListen = useCallback((delayMs: number) => {
    if (cooldownRef.current) window.clearTimeout(cooldownRef.current);
    deferralStartRef.current = 0;
    const attempt = () => {
      cooldownRef.current = null;
      if (!activeRef.current || busyRef.current) return;
      // Paused by a tap: the next one opens it. (Paused because they are
      // talking with someone, it stays open, for "I'm back" alone.)
      if (pausedRef.current === "tap") return;
      // A hidden tab's recogniser is ended at once by the browser. Coming back
      // to the page opens the mic.
      if (document.hidden && !isNativeShell) return;
      if (recRef.current) {
        cooldownRef.current = window.setTimeout(attempt, LISTEN_RETRY_MS);
        return;
      }
      const now = Date.now();
      if (appAudioBusy()) {
        // A book being read aloud, a video: known sound, for as long as it
        // takes. No valve, or the mic would open over the narrator. It also
        // counts as activity: listening to a chapter is not five quiet minutes.
        deferralStartRef.current = 0;
        lastActivityRef.current = now;
        if (stateRef.current !== "idle") setFsm("idle");
        cooldownRef.current = window.setTimeout(attempt, LISTEN_RETRY_MS);
        return;
      }
      if (optsRef.current.isAudioActive?.()) {
        if (!deferralStartRef.current) deferralStartRef.current = now;
        if (now - deferralStartRef.current < LISTEN_DEFER_MAX_MS) {
          cooldownRef.current = window.setTimeout(attempt, LISTEN_RETRY_MS);
          return;
        }
        // Valve open: something claims to be audible for 20s+ (wedged
        // foreign speechSynthesis?) — listen anyway rather than go mute.
      }
      deferralStartRef.current = 0;
      startListeningRef.current();
    };
    cooldownRef.current = window.setTimeout(attempt, Math.max(0, delayMs));
  }, [setFsm]);

  // Something started playing while the mic was open (Listen on the Read tab):
  // close it, and let the gate above reopen it when the sound stops.
  useEffect(() => onAppAudio((busy) => {
    if (!busy || !activeRef.current) return;
    if (busyRef.current) {
      if (sentRef.current !== null) closeMic("sound"); // or the mic hears it as "more"
      return;
    }
    closeMic("sound");
    if (!busyRef.current) scheduleListenRef.current(0);
  }), [closeMic]);

  // ---- One full turn: send → speak (interruptible) → resume -------------
  /** `given`: a reply already on its way (startHeld), so nothing is sent. */
  const handleUtterance = useCallback(async (text: string, given?: Promise<string>) => {
    // "Stop hands-free" is obeyed here, before any model is involved: the
    // user has been interrupted and needs the mic closed NOW. Every route an
    // utterance takes (a normal turn, a verified barge-in) passes through
    // this function, so this one check covers them all. The notice is spoken
    // because they may not be looking; stopAll leaves the voice alone.
    if (isStopHandsFreeCommand(text)) {
      const speakFn = optsRef.current.speak;
      teardownRecognition(); // its last words were the command, not a message
      stopAllRef.current();
      try { speakFn?.(offNotice(HANDS_FREE_OFF_NOTICE)); } catch { /* no-op */ }
      return;
    }
    const gen = generationRef.current;
    const turn = ++turnRef.current;
    busyRef.current = true;
    // Commands are over as soon as they are said. For anything else the mic
    // stays open a little, in case the sentence was not finished.
    if (recRef.current && !optsRef.current.isCommand?.(text)) {
      sentRef.current = text;
      // From then on new words are a new message, and the mic stays open for
      // them: a reply that uses tools can take half a minute.
      const queueFromHere = () => {
        carryOnRef.current = null;
        // The app is mid-word (it reports whole stretches): wait for it.
        if (recRef.current?.hearing()) carryOnRef.current = window.setTimeout(queueFromHere, 900);
        else queueingRef.current = true;
      };
      if (carryOnRef.current) window.clearTimeout(carryOnRef.current);
      carryOnRef.current = window.setTimeout(queueFromHere, CARRY_ON_MS);
    } else {
      teardownRecognition();
    }
    setFsm("thinking");
    const sentAt = Date.now();
    const mineNow = () => activeRef.current && gen === generationRef.current && turn === turnRef.current;
    const company = given || optsRef.current.isCommand?.(text) ? null : optsRef.current.company?.(text) ?? null;
    const co = company ? { line: null as Promise<void> | null, aside: null as Promise<void> | null, over: false, hear: (_: string) => {} } : null;
    companyRef.current = co;
    if (company && co) {
      /** When the last line ended, and when the mic may open (again). */
      let lastLine = Date.now(), micFrom = 0;
      /** Say one line in passing, then back to thinking. */
      const sayLine = (line: string): Promise<void> => {
        if (!line || !mineNow() || co.over) return Promise.resolve();
        // An answer whose window closed (the main model was told what had
        // been said before it) becomes an opener instead: never two answers.
        line = company.usable?.(line) ?? line;
        closeMic("company");
        setFsm("speaking");
        setSaying(line);
        company.heard?.(line);
        voiceLog("said while working", line);
        co.line = new Promise<void>((resolve) => {
          optsRef.current.speak(line, { passing: true, onDone: () => resolve() });
        }).then(() => {
          co.line = null;
          setSaying(null);
          lastLine = Date.now();
          micFrom = lastLine + POST_TTS_COOLDOWN_MS;
          if (mineNow()) setFsm("thinking");
        });
        return co.line;
      };
      /** This turn is over; say `line` and go back to listening. */
      const drop = (line: string) => {
        turnRef.current += 1;
        optsRef.current.cancelTurn?.();
        optsRef.current.stopSpeaking();
        void handleUtteranceRef.current("", Promise.resolve(line));
      };
      co.hear = (said) => {
        voiceLog("heard while thinking", "", said);
        if (isCancel(said)) { queuedRef.current = ""; drop("Okay, I've stopped."); return; }
        keepForNext(said);
        setInterim(said);
        // A command ("next page"), or two things at once: in order, afterwards.
        if (!optsRef.current.working?.() || optsRef.current.isCommand?.(said) || co.aside) return;
        co.aside = company.aside(said).then(async (a) => {
          if (!mineNow() || a.do === "next") { if (mineNow()) { setInterim(""); await sayLine(a.say); } return; }
          // Dealt with here, so no longer waiting. Anything said since stays.
          const unkeep = () => { const q = queuedRef.current, i = q.lastIndexOf(said); if (i >= 0) queuedRef.current = (q.slice(0, i) + q.slice(i + said.length)).trim(); };
          setInterim("");
          if (a.do === "stop") { unkeep(); drop("Okay, I've stopped."); return; }
          if (a.do === "reply") { unkeep(); await sayLine(a.say); return; }
          // "No, the other book": start again with both, if nothing was done yet.
          if (optsRef.current.takeBack?.()) {
            unkeep();
            turnRef.current += 1;
            optsRef.current.stopSpeaking();
            void handleUtteranceRef.current(`${text.replace(/[.\s]+$/, "")}. ${said}`);
          } else await sayLine("Sure, I'll get to that right after this.");
        }).catch(() => { /* still kept for the next message */ }).finally(() => { co.aside = null; });
      };
      const listenIn = () => {
        sentRef.current = text; // still "thinking" to the person
        queueingRef.current = true;
        fullRef.current = "";
        setListeningIn(openRecognizerRef.current((heard) => {
          setListeningIn(false);
          micFrom = Date.now() + (heard ? 0 : DEAD_MIC_RETRY_MS);
          if (!heard || !mineNow()) return;
          if (isStopHandsFreeCommand(heard)) { handleUtteranceRef.current(heard); return; }
          co.hear(heard);
        }));
      };
      void (async () => {
        const began = Date.now();
        const ending = guessTurn(text);
        const sayAt = ending === "done" ? COMPANY_FIRST_MS : ending === "unsure" ? COMPANY_UNSURE_MS : CARRY_ON_MS + 200;
        let opener: string | null = null, asked = false, opened = false, lines = 0;
        while (mineNow() && !co.over) {
          await new Promise((r) => window.setTimeout(r, 200));
          if (!mineNow() || co.over) return;
          const now = Date.now();
          if (pausedRef.current || !optsRef.current.working?.() || now - began < COMPANY_CALL_MS) continue;
          if (!asked) { asked = true; void company.first().then((l) => { opener = l; }, () => { opener = ""; }); }
          if (co.line || co.aside || appAudioBusy() || optsRef.current.isAudioActive?.()) continue;
          if (recRef.current?.hearing() || recRef.current?.settling()) continue;
          if (!opened) {
            // An answer from the book's card is said as soon as it is ready:
            // it is the reply's start, not a filler to hold back.
            if (opener === null || (now - began < sayAt && !company.answered?.())) continue;
            opened = true;
            await sayLine(opener);
          } else if (now - lastLine >= COMPANY_GAPS_MS[Math.min(lines, COMPANY_GAPS_MS.length - 1)]) {
            const line = await company.next();
            if (!mineNow() || co.over) return;
            if (line && !co.line && !co.aside && !recRef.current?.hearing() && !recRef.current?.settling()) await sayLine(line);
            lines++;
            lastLine = Date.now();
          } else if (!recRef.current && now >= micFrom && (isNativeShell || !document.hidden)) listenIn();
        }
      })();
    }
    /** Before any sound: let whoever is talking finish, and keep it. False =
     *  this turn is over (stopped, or carried on from). */
    const quietMic = async (): Promise<boolean> => {
      const mine = mineNow;
      // Paused meanwhile: the answer keeps until they are back.
      while (mine() && pausedRef.current) await new Promise((r) => window.setTimeout(r, 150));
      const until = Date.now() + TALKING_MAX_MS;
      if (co) {
        // No new lines; let the one being said, and whoever spoke, finish.
        co.over = true;
        while (mine() && Date.now() < until && (co.line || co.aside)) await new Promise((r) => window.setTimeout(r, 50));
      }
      while (mine() && Date.now() < until && (recRef.current?.hearing() || recRef.current?.settling())) {
        await new Promise((r) => window.setTimeout(r, 150));
      }
      if (!mine()) return false;
      if (recRef.current) closeMic("reply");
      return true;
    };
    let pendingBargeText: string | null = null;
    // Set by the model (change_modes) during this turn: close the session
    // AFTER the reply has played, so its goodbye is heard and never cut off.
    let endRequested = false;
    /** Say the reply: `begin` starts the TTS session and hands it the one
     *  onDone that ends "speaking". Barge-in is armed around it. */
    const speakTurn = (begin: (onDone: (r: { reason: SpeakEndReason }) => void) => void): Promise<void> => {
      setFsm("speaking");
      return new Promise<void>((resolve) => {
        let settled = false;
        let armTimer: number | null = null;
        const finish = () => {
          if (settled) return;
          settled = true;
          if (armTimer) window.clearTimeout(armTimer);
          bargeCallbackRef.current = null;
          resolve();
        };
        // Barge-in: detect (VAD) → verify (pause + listen) → recover
        // (resume on false alarm) or commit (stop + treat as next turn).
        const armBarge = () => {
          if (settled) return;
          bargeCallbackRef.current = () => {
            if (settled || verifyingRef.current || pausedRef.current) return;
            bargeCallbackRef.current = null; // one verification at a time
            const o = optsRef.current;
            if (!o.pauseSpeaking || !o.resumeSpeaking) {
              // No pause support — legacy hard interrupt.
              o.stopSpeaking(); // settles the session → finish()
              return;
            }
            verifyingRef.current = true;
            const verify = () => {
            if (settled) { verifyingRef.current = false; return; }
            if (!o.pauseSpeaking || !o.resumeSpeaking) { verifyingRef.current = false; return; }
            o.pauseSpeaking();
            setFsm("listening");
            const opened = openRecognizerRef.current((verifiedText) => {
              verifyingRef.current = false;
              if (settled) {
                // The paused session ended externally mid-verification
                // (another speaker button, Read Aloud off). Don't discard
                // what the user dictated — commit it as the next turn.
                if (verifiedText && activeRef.current) {
                  void Promise.resolve().then(() => { if (activeRef.current) handleUtteranceRef.current(verifiedText); });
                }
                return;
              }
              if (!activeRef.current) return; // stopAll already resumed audio
              if (verifiedText) {
                pendingBargeText = verifiedText;
                optsRef.current.stopSpeaking(); // settles → finish()
              } else {
                // False alarm (cough / noise) — resume from the pause
                // point, never restart, and re-arm for real interruptions.
                setFsm("speaking");
                optsRef.current.resumeSpeaking?.();
                optsRef.current.duckSpeaking?.(1, UNDUCK_MS);
                armTimer = window.setTimeout(armBarge, 400);
              }
            }, VERIFY_GIVE_UP_MS);
            if (!opened) {
              verifyingRef.current = false;
              setFsm("speaking");
              o.resumeSpeaking();
              o.duckSpeaking?.(1, UNDUCK_MS);
              armTimer = window.setTimeout(armBarge, 400);
            }
            };
            // Soft, not sudden: fade under their first words, then check.
            if (o.duckSpeaking?.(DUCK_LEVEL, DUCK_MS)) armTimer = window.setTimeout(verify, DUCK_MS);
            else verify();
          };
        };
        if (bargeInRef.current && vadRef.current) {
          // Grace period so the assistant's opening words can't self-trigger.
          armTimer = window.setTimeout(armBarge, BARGE_GRACE_MS);
        }
        // The ONLY exit from "speaking": the TTS session settles. Real
        // playout events + useReadAloud's stall watchdog guarantee this
        // fires exactly once — ended, stopped, superseded, or error.
        begin(({ reason }) => { optsRef.current.onHeard?.(reason === "ended" ? 1 : -1); if (reason === "ended") whoSpoke.answered(); finish(); });
      });
    };
    // SPEAKING WHILE IT IS WRITTEN: the reply's first finished sentence starts
    // the voice while the model is still writing the rest (and while a tool
    // round runs), the way a streaming voice assistant does. Waiting for the
    // whole reply used to add its full generation time to every turn.
    let stream: SpeechStream | null = null;
    let streamSaid: Promise<void> | null = null;
    /** Resolves true once the stream is speaking, false if the turn is over. */
    let streamStart: Promise<boolean> | null = null;
    let streamed = "";
    /** The declared type, not what the compiler narrowed it to: both are set
     *  inside callbacks. */
    const streaming = (): Promise<boolean> | null => streamStart;
    const spoken = (): Promise<void> | null => streamSaid;
    const live = (): SpeechStream | null => stream;
    const onSpeakable = optsRef.current.speakStream && !given
      ? (soFar: string) => {
          streamed = soFar;
          if (stream) { stream.push(soFar); return; }
          if (streamStart) return; // starting: it pushes the latest itself
          streamStart = (async () => {
            const hold = guessTurn(text) === "done" ? 0 : sentAt + STREAM_HOLD_MS - Date.now();
            if (hold > 0) await new Promise((r) => window.setTimeout(r, hold));
            if (!mineNow() || !(await quietMic()) || !mineNow()) return false;
            const speakStream = optsRef.current.speakStream;
            if (!speakStream) return false;
            streamSaid = speakTurn((onDone) => {
              stream = speakStream({ onDone });
              stream.push(streamed);
            });
            return true;
          })();
        }
      : undefined;
    try {
      const said = given ? null : optsRef.current.localCommand?.(text) ?? null;
      const reply = given ? await given : said !== null
        ? said
        : await optsRef.current.onUtterance(text, { endSession: () => { endRequested = true; }, onSpeakable });
      const started = streaming();
      if (started) {
        // Already speaking (or the turn ended before it could): finish from
        // the reply as it ended up, then wait for the last sentence.
        if (!(await started)) return;
        live()?.end(reply || "");
        await spoken();
      } else {
        // activeRef alone is not enough: hands-free may have been toggled OFF
        // and ON again while the model was thinking — activeRef is true again,
        // but this turn belongs to the dead session and must not speak its
        // stale reply over the new session's open mic.
        if (!(await quietMic())) return;
        if (reply && reply.trim()) {
          await speakTurn((onDone) => optsRef.current.speak(reply, { onDone }));
        }
      }
    } catch (e) {
      voiceLog("the turn failed", e instanceof Error ? e.name : "error");
      // What was already being said is finished first (what it had is true).
      const started = streaming();
      if (started && (await started)) {
        live()?.end();
        await spoken();
      }
      // sendMessage's toast covers sighted use, but in hands-free the user may
      // not be looking at the screen — a swallowed failure here was pure
      // silence (mic reopens, nothing acknowledges the lost turn). Speak a
      // one-line ack through the SAME TTS path as replies: its onDone settles
      // exactly once on every terminal path (useReadAloud's completion
      // contract), so the finally block below still owns the cooldown →
      // listening handoff — no timer, no new exit from "speaking". The
      // generation check mirrors the reply path: a turn orphaned by stopAll
      // must never speak over a newer session's open mic.
      if (await quietMic()) {
        playSound("trouble");
        await new Promise((r) => window.setTimeout(r, TROUBLE_MS));
        if (!mineNow()) return;
        setFsm("speaking");
        await new Promise<void>((resolve) => {
          optsRef.current.speak(
            "Hmm, that didn't go through. Say it again, or check your connection.",
            { onDone: () => resolve() },
          );
        });
      }
    } finally {
      // Never leave a streamed reply open: its session would count as audible
      // forever and keep the mic shut.
      live()?.end();
      // A stale generation owns nothing anymore — a newer session may be
      // live, so leave busyRef, the FSM, and scheduling entirely to it.
      // So does a turn that was taken back: its speaker is still talking.
      if (gen === generationRef.current && turn === turnRef.current) {
        busyRef.current = false;
        companyRef.current = null;
        if (!activeRef.current) {
          setFsm("idle");
        } else if (endRequested) {
          // The model was asked to end the session and its reply has now
          // finished (or was cut short) — close the mic for good. This wins
          // over a barge-in: the user asked to stop.
          stopAllRef.current();
        } else if (pendingBargeText || queuedRef.current) {
          // Already said, during the reply (a verified interruption) or while
          // it was being worked out: the next turn, at once (no cooldown:
          // they're mid-thought).
          const t = [queuedRef.current, pendingBargeText].filter(Boolean).join(" ");
          queuedRef.current = "";
          void Promise.resolve().then(() => { if (activeRef.current) handleUtteranceRef.current(t); });
        } else {
          // Cooldown starts from the REAL end of audio (onDone), and
          // scheduleListen additionally refuses to open over audible sound
          // (covers "superseded": the user played some other message — wait
          // for it to finish before reopening the mic).
          scheduleListenRef.current(POST_TTS_COOLDOWN_MS);
        }
      }
    }
  }, [teardownRecognition, closeMic, keepForNext, setFsm]);

  /** Leave them alone, without ending the conversation.
   *  "tap": an earbud, or the button. Whatever it was in the middle of waits,
   *  a half-said reply included, and the next tap carries on from there.
   *  "talking": they are talking with someone. What was being answered was
   *  most likely part of that, so it is dropped, not kept for later. */
  const pause = useCallback((why: PauseWhy = "tap") => {
    if (!activeRef.current || pausedRef.current) return;
    voiceLog("paused", why);
    const rest = why === "tap" && !verifyingRef.current ? unsent() : "";
    pausedRef.current = why;
    setPaused(why);
    whoSpoke.setPaused(true);
    playSound("close");
    lastActivityRef.current = Date.now();
    teardownRecognition();
    setInterim("");
    if (why === "talking") {
      heldRef.current = null;
      queuedRef.current = "";
      if (busyRef.current) {
        turnRef.current += 1; // the turn in progress must not speak
        if (stateRef.current === "thinking") optsRef.current.cancelTurn?.();
        busyRef.current = false;
        companyRef.current = null;
        optsRef.current.stopSpeaking();
      }
      verifyingRef.current = false;
      setFsm("idle");
      scheduleListenRef.current(0);
      return;
    }
    if (rest) {
      if (busyRef.current) keepForNext(rest);
      else heldRef.current = { text: rest, at: Date.now() };
    }
    if (verifyingRef.current) { verifyingRef.current = false; pausedSpeechRef.current = true; } // already silent
    else if (stateRef.current === "speaking") { optsRef.current.pauseSpeaking?.(); pausedSpeechRef.current = true; }
    setFsm(busyRef.current ? stateRef.current : "idle");
  }, [unsent, teardownRecognition, keepForNext, setFsm]);

  const resume = useCallback(() => {
    if (!activeRef.current || !pausedRef.current) return;
    voiceLog("carried on", pausedRef.current);
    pausedRef.current = null;
    setPaused(null);
    whoSpoke.setPaused(false);
    lastActivityRef.current = Date.now();
    if (pausedSpeechRef.current) {
      pausedSpeechRef.current = false;
      setFsm("speaking");
      optsRef.current.resumeSpeaking?.();
      optsRef.current.duckSpeaking?.(1, UNDUCK_MS);
      return;
    }
    playSound("open");
    setFsm(stateRef.current); // the notification says so too
    if (!busyRef.current && !recRef.current) scheduleListenRef.current(0);
  }, [setFsm]);

  const itWasMe = useCallback(() => {
    const said = whoSpoke.takeIgnored();
    if (!said || !activeRef.current) return;
    sendNative({ type: "voice-me" });
    if (pausedRef.current) return;
    if (busyRef.current) { keepForNext(said); return; }
    teardownRecognition();
    void handleUtteranceRef.current(said);
  }, [keepForNext, teardownRecognition]);

  // From lib/whoSpoke.ts (two people talking; "I'm back") and the earbud.
  useEffect(() => whoSpoke.onAct((a) => { if (a === "pause") pause("talking"); else resume(); }), [pause, resume]);
  useEffect(() => onNative("earbud-tap", () => { if (pausedRef.current) resume(); else pause("tap"); }), [pause, resume]);

  const stopAll = useCallback(() => {
    // Heard, and in no message: the pause after it was still running, or it
    // was waiting for the reply to end. Not sent unasked, but not lost.
    const leftover = [heldRef.current?.text, ...(companyRef.current ? [queuedRef.current, unsent()] : [queuedRef.current && !unsent() ? queuedRef.current : unsent()])].filter(Boolean).join(" ");
    companyRef.current = null;
    heldRef.current = null;
    queuedRef.current = "";
    // A reply held by the pause would otherwise hang there, neither on nor off.
    if (pausedSpeechRef.current) optsRef.current.stopSpeaking();
    pausedSpeechRef.current = false;
    pausedRef.current = null;
    setPaused(null);
    whoSpoke.fresh(false);
    if (leftover && activeRef.current) { voiceLog("switched off with words unsent", "", leftover); optsRef.current.onLeftover?.(leftover); }
    generationRef.current += 1; // orphan any in-flight turn (see handleUtterance)
    const wasVerifying = verifyingRef.current;
    if (activeRef.current) playSound("close");
    activeRef.current = false;
    busyRef.current = false;
    verifyingRef.current = false;
    if (cooldownRef.current) { window.clearTimeout(cooldownRef.current); cooldownRef.current = null; }
    micCheckRef.current?.cancel();
    micCheckRef.current = releaseRef.current = null;
    teardownRecognition();
    destroyVad();
    // Hands-free OFF closes the MIC, not the voice: an in-flight reply keeps
    // playing (and is never replayed) — the per-message speaker button and
    // the Read Aloud toggle still silence it on demand. Resume ONLY a pause
    // that barge-in verification itself created: a pause the user made via
    // the mini-player is theirs and must survive the toggle.
    if (wasVerifying) { optsRef.current.resumeSpeaking?.(); optsRef.current.duckSpeaking?.(1, UNDUCK_MS); }
    setInterim("");
    setFsm("idle");
    setActive(false);
    if (releaseReloadsRef.current) {
      window.setTimeout(releaseReloadsRef.current, RELOAD_AFTER_MS);
      releaseReloadsRef.current = null;
    }
    if (silenceTimerRef.current) { window.clearInterval(silenceTimerRef.current); silenceTimerRef.current = null; }
    if (isNativeShell) nativeHandsFree.stop(); // releases the app's mic service
    try { wakeLockRef.current?.release?.(); } catch { /* no-op */ }
    wakeLockRef.current = null;
  }, [teardownRecognition, unsent, destroyVad, setFsm]);

  // Nobody is looking at the screen, and a reply that uses tools can take half
  // a minute: silence must not sound like a dropped connection.
  useEffect(() => {
    if (!active || paused || state !== "thinking") return;
    let t = 0, wait = companyRef.current ? WORKING_COMPANY_MS : WORKING_FIRST_MS;
    const again = () => {
      if (!recRef.current?.hearing() && !optsRef.current.isAudioActive?.()) playSound("working");
      wait = Math.min(WORKING_MAX_MS, wait * 1.35);
      t = window.setTimeout(again, wait);
    };
    t = window.setTimeout(again, wait);
    return () => window.clearTimeout(t);
  }, [active, paused, state]);

  const sendNow = useCallback(() => {
    if (activeRef.current) recRef.current?.flush();
  }, []);

  // Keep callback refs current.
  useEffect(() => { startListeningRef.current = startListening; }, [startListening]);
  useEffect(() => { scheduleListenRef.current = scheduleListen; }, [scheduleListen]);
  useEffect(() => { handleUtteranceRef.current = handleUtterance; }, [handleUtterance]);
  useEffect(() => { stopAllRef.current = stopAll; }, [stopAll]);
  useEffect(() => { openRecognizerRef.current = openRecognizer; }, [openRecognizer]);

  // React to the barge-in toggle while a session is live.
  useEffect(() => {
    bargeInRef.current = bargeIn;
    if (!activeRef.current) return;
    if (bargeIn) void initVad();
    else destroyVad();
  }, [bargeIn, initVad, destroyVad]);

  // "When I pause" was changed: whatever was learned belonged to the old
  // choice, and a pause already running is timed again by the new one.
  useEffect(() => voicePrefs.subscribe((now, before) => {
    if (now.patience === before.patience) return;
    learnedRef.current = 1;
    recRef.current?.recheck();
  }), []);

  const begin = useCallback((): boolean => {
    if (!SR) { toast.error("Hands-free needs speech recognition — try Chrome or Edge."); return false; }
    if (activeRef.current) return false;
    activeRef.current = true;
    whoSpoke.fresh(true);
    toast.dismiss("hands-free-refused");
    releaseReloadsRef.current = holdReloads();
    learnedRef.current = 1;
    setActive(true);
    // Dismiss any open soft keyboard: entering voice mode is a modality
    // switch — the composer must not keep focus (Gemini Live / ChatGPT voice
    // convention; also stops pocket keyboard clicks cold).
    try { (document.activeElement as HTMLElement | null)?.blur?.(); } catch { /* no-op */ }
    lastActivityRef.current = Date.now();
    if (silenceTimerRef.current) window.clearInterval(silenceTimerRef.current);
    silenceTimerRef.current = window.setInterval(() => {
      if (!activeRef.current) return;
      if (busyRef.current && !pausedRef.current) { lastActivityRef.current = Date.now(); return; } // thinking/speaking counts as activity
      if (Date.now() - lastActivityRef.current >= (pausedRef.current ? PAUSED_STOP_MS : SILENCE_STOP_MS)) {
        const speakFn = optsRef.current.speak;
        stopAllRef.current();
        try { speakFn?.(offNotice("It's been quiet for a while, so I've stopped listening. Tap the mic when you need me.")); } catch { /* no-op */ }
      }
    }, 30000);
    if (isNativeShell) {
      // The app's foreground service holds the mic from here on, screen on or
      // off — so no wake lock: the screen may sleep like any other app's.
      nativeHandsFree.start();
    } else {
      void probeLocalAsr();
      // Not waited for: the mic must open while the tap still counts.
      void (async () => {
        try {
          const lock = await (navigator as any).wakeLock?.request("screen");
          if (activeRef.current) wakeLockRef.current = lock; else await lock?.release?.();
        } catch { /* optional */ }
      })();
    }
    if (bargeInRef.current) void initVad();
    return true;
  }, [initVad]);

  const start = useCallback(() => {
    if (!begin()) return;
    // Respect the audio gate from the very first listen (e.g. hands-free
    // re-enabled while the previous reply is still being spoken).
    scheduleListen(0);
  }, [scheduleListen, begin]);
  useEffect(() => { startRef.current = start; }, [start]);

  const startHeld = useCallback(async (): Promise<MicAnswer | "unsupported"> => {
    if (!SR) return "unsupported";
    if (!begin()) return "open"; // already on
    const mic = checkMic(SR);
    micCheckRef.current = mic;
    const words = new Promise<string>((resolve) => { releaseRef.current = resolve; });
    void handleUtterance("", Promise.all([words, mic.final]).then(([say]) => say));
    void mic.final.then((a) => {
      if (micCheckRef.current !== mic) return; // stopped meanwhile
      micCheckRef.current = null;
      if (a === "open") return;
      stopAll();
      void sayMicRefused(() => startRef.current());
    });
    return mic.soon;
  }, [begin, handleUtterance, stopAll]);

  const release = useCallback((say: string) => {
    releaseRef.current?.(say);
    releaseRef.current = null;
  }, []);

  const toggle = useCallback(() => {
    // Paused, the button they can see says "paused": it carries on.
    if (pausedRef.current) resume();
    else if (activeRef.current) stopAll();
    else start();
  }, [start, stopAll, resume]);

  // Pause while the tab is hidden; resume on return (through the same gate —
  // returning to the tab mid-playback must not open the mic over audio).
  useEffect(() => {
    // In the app, hidden is normal (screen off) and the mic is the app's —
    // nothing to tear down or re-acquire.
    if (isNativeShell) return;
    const onVis = () => {
      if (!activeRef.current) return;
      if (document.hidden) {
        const wasVerifying = verifyingRef.current;
        // Barge-in had already heard words: they are the interruption.
        if (wasVerifying && recRef.current?.text()) { recRef.current.flush(); return; }
        if (wasVerifying) teardownRecognition();
        else closeMic("hidden");
        if (wasVerifying) {
          // The verify recognizer died with its onText callback — recover by
          // hand or the reply stays paused and busyRef never clears: audio
          // frozen mid-sentence, mic closed, session deadlocked. (Barge-in
          // stays disarmed for the rest of this reply; the next reply re-arms.)
          verifyingRef.current = false;
          setFsm("speaking");
          optsRef.current.resumeSpeaking?.();
          optsRef.current.duckSpeaking?.(1, UNDUCK_MS);
        }
      } else {
        (async () => { try { wakeLockRef.current = await (navigator as any).wakeLock?.request("screen"); } catch { /* optional */ } })();
        if (!busyRef.current) scheduleListenRef.current(LISTEN_RETRY_MS);
      }
    };
    document.addEventListener("visibilitychange", onVis);
    return () => document.removeEventListener("visibilitychange", onVis);
  }, [teardownRecognition, closeMic]);

  // The Stop button on the app's notification.
  useEffect(() => onNative("handsfree-stop", () => {
    if (activeRef.current) stopAllRef.current();
  }), []);

  // Cleanup on unmount.
  useEffect(() => () => { stopAllRef.current(); }, []);

  return { supported, active, state, interim, start, startHeld, release, stop: stopAll, toggle, sendNow, listeningIn, saying, paused, pause, resume, itWasMe };
}
