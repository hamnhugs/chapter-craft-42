// The app's sounds: one small instrument with one rule, so that they are
// learned by using the app and never have to be explained.
//
//   opening rises, closing falls   a shelf and the microphone alike
//   sent hops up and away          it left
//   kept lands on one warm note    it is on the shelf / in the notebook
//   working ticks softly           someone is busy, nothing is wrong
//   trouble knocks twice, low      that did not go through
//   passing a shelf                one note per place, higher to the right
//
// They are made for ears with something in them: struck and left to ring (that
// is learned faster and annoys less than a held tone), under 2.6 kHz, well
// below a spoken reply. Why each is as it is: docs/sounds/README.md
//
// None of them is registered with lib/appAudio.ts, on purpose. That closes the
// hands-free mic, and a sound must not cost anyone words. So every one of them
// has to pass docs/sounds/check.sh: the app's own speech detector must not take
// it for talking.

import { voicePrefs } from "@/lib/voicePrefs";

export type Sound = "open" | "close" | "sent" | "kept" | "working" | "trouble" | "pass" | "shelf-open" | "shelf-close";

/** Seconds, start to silence. */
export const LENGTH: Record<Sound, number> = {
  open: 0.28, close: 0.28, sent: 0.26, kept: 0.24, working: 0.16, trouble: 0.19, pass: 0.09, "shelf-open": 0.28, "shelf-close": 0.24,
};
/** Later than this it no longer belongs to what happened, so it is left out. */
const TOO_LATE_MS = 350;
/** The same sound twice within this is one to the ear. */
const MIN_GAP_MS: Partial<Record<Sound, number>> = { pass: 45, kept: 250 };
/** …but it may wait this long for the one before it. */
const MAX_WAIT_S = 0.6;
/** Two different ones are kept this far apart, or the ear makes them one. */
const APART_S = 0.1;
/** The sound path stays open this long after, then is let go (battery). */
const LET_GO_MS = 4000;

// C major pentatonic: no two of these can clash, in any order.
const G5 = 784, C6 = 1046.5, E6 = 1318.5;
/** One note for each place in the gallery, left to right. */
const PLACES = [784, 880, 1046.5, 1174.7, 1318.5, 1568];

export interface SoundOptions {
  /** Cents off, a hair each time, so the hundredth is not a stuck record. */
  cents?: number;
  /** For "pass": which shelf, counted from the left. */
  place?: number;
  /** For "pass": -1 when moving left, 1 when moving right. */
  way?: number;
}

/** Draws a sound into any context, also an offline one (docs/sounds). */
export function drawSound(ctx: BaseAudioContext, kind: Sound, at: number, { cents = 0, place = 0, way = 0 }: SoundOptions = {}): void {
  const out = ctx.createBiquadFilter();
  out.type = "lowpass";
  out.frequency.value = 2400;
  let end: AudioNode = out;
  /** From where to where between the ears. */
  const pan = (from: number, to: number, s: number) => {
    if (typeof ctx.createStereoPanner !== "function") return;
    const p = ctx.createStereoPanner();
    p.pan.setValueAtTime(from, at);
    p.pan.linearRampToValueAtTime(to, at + s);
    out.connect(p);
    end = p;
  };
  let left = 0;
  const source = (osc: AudioScheduledSourceNode, start: number, stop: number) => {
    left++;
    // The last one to end takes the graph with it.
    osc.onended = () => { if (--left === 0) end.disconnect(); };
    osc.start(at + start);
    osc.stop(at + stop);
  };
  const note = (from: number, to: number, start: number, attack: number, stop: number, peak: number) => {
    const osc = ctx.createOscillator(), gain = ctx.createGain();
    osc.type = "sine";
    osc.detune.value = cents;
    osc.frequency.setValueAtTime(from, at + start);
    if (to !== from) osc.frequency.exponentialRampToValueAtTime(to, at + start + 0.03);
    gain.gain.setValueAtTime(0, at + start);
    gain.gain.linearRampToValueAtTime(peak, at + start + attack);
    gain.gain.exponentialRampToValueAtTime(0.0001, at + stop - 0.01);
    gain.gain.linearRampToValueAtTime(0, at + stop);
    osc.connect(gain).connect(out);
    source(osc, start, stop);
  };
  /** A struck bar: the note, and the overtone of a real one, which dies at
   *  once. 2.76 times and not 2: whole numbers are what a voice has, and with
   *  them the speech detector took these for someone talking. */
  const key = (f: number, start: number, stop: number, peak: number) => {
    note(f, f, start, 0.008, stop, peak);
    note(f * 2.76, f * 2.76, start, 0.004, start + 0.06, peak * 0.4);
  };
  /** Pages running past a thumb: short soft breaths, `gaps` seconds apart. */
  const pages = (starts: number[], peak: number) => {
    const n = Math.floor(ctx.sampleRate * 0.03), buf = ctx.createBuffer(1, n, ctx.sampleRate), d = buf.getChannelData(0);
    for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * Math.sin((Math.PI * i) / n) ** 2;
    for (const [i, s] of starts.entries()) {
      const src = ctx.createBufferSource(), gain = ctx.createGain();
      src.buffer = buf;
      gain.gain.value = peak * (1 - (0.5 * i) / starts.length);
      src.connect(gain).connect(out);
      source(src, s, s + 0.03);
    }
  };

  switch (kind) {
    case "open": key(G5, 0, 0.11, 0.085); key(C6, 0.085, LENGTH.open, 0.085); break;
    case "close": key(C6, 0, 0.11, 0.085); key(G5, 0.085, LENGTH.close, 0.085); break;
    case "shelf-open":
      pan(-0.2, 0.2, 0.4);
      pages([0, 0.05, 0.1, 0.16, 0.23], 0.05);
      key(G5, 0, 0.1, 0.05); key(C6, 0.1, LENGTH["shelf-open"], 0.05);
      break;
    case "shelf-close":
      pan(0.2, -0.1, 0.3);
      pages([0, 0.05, 0.1, 0.15], 0.045);
      key(C6, 0, 0.1, 0.05); key(G5, 0.1, LENGTH["shelf-close"], 0.05);
      break;
    case "sent":
      pan(-0.25, 0.35, 0.2);
      // The hop is quick for a reason: a slower, lower one (G4 to G5 in 90 ms)
      // was taken for talking by the app's own speech detector.
      note(659.3, 1318.5, 0, 0.015, 0.2, 0.13); // the bubble, E5 up to E6
      note(1568, 1568, 0.06, 0.012, LENGTH.sent, 0.04); // its small sparkle, G6
      break;
    case "kept": pages([0], 0.06); key(G5, 0.012, LENGTH.kept, 0.075); key(E6, 0.012, 0.16, 0.05); break;
    case "working": key(E6, 0, 0.07, 0.03); key(C6, 0.08, LENGTH.working, 0.024); break;
    case "trouble": key(659.3, 0, 0.06, 0.1); key(659.3, 0.12, LENGTH.trouble, 0.1); break;
    case "pass": {
      pan(way * 0.25, way * 0.25, 0.01);
      // Up to the top and back down: with many shelves neighbours still differ.
      const round = 2 * (PLACES.length - 1), i = place % round;
      key(PLACES[i < PLACES.length ? i : round - i], 0, LENGTH.pass, 0.045);
      break;
    }
  }
  end.connect(ctx.destination);
}

let ctx: AudioContext | null = null;
let letGo: ReturnType<typeof setTimeout> | undefined;
const last = new Map<Sound, number>();
/** When the sound now playing ends, on the context's clock. */
let until = 0;

function open(): AudioContext | null {
  if (typeof window === "undefined" || typeof window.AudioContext !== "function") return null;
  if (!ctx || ctx.state === "closed") { ctx = new AudioContext({ latencyHint: "interactive" }); until = 0; }
  clearTimeout(letGo);
  const mine = ctx;
  letGo = setTimeout(() => { void mine.suspend().catch(() => { /* already gone */ }); }, LET_GO_MS);
  return ctx;
}

/** Someone started talking: wake the earphones now. Bluetooth ones
 *  swallow the first moments of a sound after silence. */
export function warmSounds(): void {
  if (!voicePrefs.get().sendSound) return;
  try {
    const c = open();
    if (c && c.state !== "running") void c.resume().catch(() => { /* no tap yet */ });
  } catch { /* a nicety: never in the way */ }
}

/** Never throws, never holds anything up. */
export function playSound(kind: Sound, options: SoundOptions = {}): void {
  if (!voicePrefs.get().sendSound) return;
  if (typeof document !== "undefined" && document.hidden && kind === "pass") return;
  const now = performance.now();
  if (now - (last.get(kind) ?? -Infinity) < (MIN_GAP_MS[kind] ?? 400)) return;
  last.set(kind, now);
  try {
    const c = open();
    if (!c) return;
    const play = () => {
      if (c.state !== "running" || performance.now() - now > TOO_LATE_MS) return;
      // Shelves going by overlap like keys under a hand; everything else
      // waits for the one before it, or is dropped if that is too long.
      let at = c.currentTime + 0.02;
      if (kind !== "pass") {
        at = Math.max(at, until ? until + APART_S : 0);
        if (at - c.currentTime > MAX_WAIT_S) return;
        until = at + LENGTH[kind];
      }
      drawSound(c, kind, at, { cents: (Math.random() - 0.5) * (kind === "sent" ? 70 : 16), ...options });
    };
    if (c.state === "running") play();
    else c.resume().then(play, () => { /* no tap yet, or a call has the sound */ });
  } catch { /* a nicety: never in the way */ }
}
