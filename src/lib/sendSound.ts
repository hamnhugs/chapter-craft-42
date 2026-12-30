// The little "off it goes" when a message is sent: a bubble that hops up an
// octave and drifts from left to right. Made for ears with something in them:
// it fades in (no click), keeps out of the sharp range above 2.5 kHz, sits well below a spoken reply
// and is over in a quarter of a second. docs/hands-free-return/README.md
//
// It is NOT registered with lib/appAudio.ts, on purpose. That closes the
// hands-free mic, and just after a send the mic is open for the rest of the
// sentence (CARRY_ON_MS in useHandsFree): a sound must not cost anyone words.

import { voicePrefs } from "@/lib/voicePrefs";

/** Seconds, start to silence. */
export const SEND_SOUND_S = 0.26;
/** Later than this it no longer says "sent", so it is left out. */
const TOO_LATE_MS = 350;
/** Two sends closer than this are one to the ear. */
const MIN_GAP_MS = 400;
/** The sound path stays open this long after, then is let go (battery). */
const LET_GO_MS = 4000;

/** Draws the sound into any context, also an offline one. `cents` detunes it a
 *  hair each time, so the hundredth is not a stuck record. */
export function drawSendSound(ctx: BaseAudioContext, at: number, cents = 0): void {
  const out = ctx.createBiquadFilter();
  out.type = "lowpass";
  out.frequency.value = 2400;
  let end: AudioNode = out;
  if (typeof ctx.createStereoPanner === "function") {
    const pan = ctx.createStereoPanner();
    pan.pan.setValueAtTime(-0.25, at);
    pan.pan.linearRampToValueAtTime(0.35, at + 0.2);
    out.connect(pan);
    end = pan;
  }
  end.connect(ctx.destination);

  const note = (from: number, to: number, start: number, attack: number, stop: number, peak: number) => {
    const osc = ctx.createOscillator(), gain = ctx.createGain();
    osc.type = "sine";
    osc.detune.value = cents;
    osc.frequency.setValueAtTime(from, at + start);
    osc.frequency.exponentialRampToValueAtTime(to, at + start + 0.03);
    gain.gain.setValueAtTime(0, at + start);
    gain.gain.linearRampToValueAtTime(peak, at + start + attack);
    gain.gain.exponentialRampToValueAtTime(0.0001, at + stop - 0.01);
    gain.gain.linearRampToValueAtTime(0, at + stop);
    osc.connect(gain).connect(out);
    osc.start(at + start);
    osc.stop(at + stop);
    return osc;
  };
  // The hop is quick for a reason: a slower, lower one (G4 to G5 in 90 ms) was
  // taken for talking by the app's own speech detector when the microphone
  // heard it. This one is not. Check any change with docs/hands-free-return/vad.py.
  note(659.3, 1318.5, 0, 0.015, 0.2, 0.13); // the bubble, E5 up to E6
  // its small sparkle, G6; the last to end takes the graph with it
  note(1568, 1568, 0.06, 0.012, SEND_SOUND_S, 0.04).onended = () => end.disconnect();
}

let ctx: AudioContext | null = null;
let letGo: ReturnType<typeof setTimeout> | undefined;
let last = -Infinity;

function open(): AudioContext | null {
  if (typeof window === "undefined" || typeof window.AudioContext !== "function") return null;
  if (!ctx || ctx.state === "closed") ctx = new AudioContext({ latencyHint: "interactive" });
  clearTimeout(letGo);
  const mine = ctx;
  letGo = setTimeout(() => { void mine.suspend().catch(() => { /* already gone */ }); }, LET_GO_MS);
  return ctx;
}

/** Someone started talking: wake the earphones now. Bluetooth ones
 *  swallow the first moments of a sound after silence. */
export function warmSendSound(): void {
  if (!voicePrefs.get().sendSound) return;
  try {
    const c = open();
    if (c && c.state !== "running") void c.resume().catch(() => { /* no tap yet */ });
  } catch { /* a nicety: never in the way */ }
}

/** The message is on its way. Never throws, never holds anything up. */
export function playSendSound(): void {
  if (!voicePrefs.get().sendSound) return;
  const now = performance.now();
  if (now - last < MIN_GAP_MS) return;
  last = now;
  try {
    const c = open();
    if (!c) return;
    const play = () => {
      if (c.state !== "running" || performance.now() - now > TOO_LATE_MS) return;
      drawSendSound(c, c.currentTime + 0.02, (Math.random() - 0.5) * 70);
    };
    if (c.state === "running") play();
    else c.resume().then(play, () => { /* no tap yet, or a call has the sound */ });
  } catch { /* a nicety: never in the way */ }
}
