/**
 * The free voice: the one already on the phone or computer. Every device has
 * several, and the first in the list is often the oldest and tinniest, so the
 * best-sounding one is picked, or the one chosen in Settings. It costs
 * nothing, needs no key, and most work with no signal.
 */
const KEY = "free_voice_uri";

type VoiceLike = Pick<SpeechSynthesisVoice, "name" | "lang" | "voiceURI" | "localService" | "default">;

/** Jokes and sound effects that Apple ships in the same list. */
const TOYS = /^(albert|bad news|bahh|bells|boing|bubbles|cellos|deranged|fred|good news|hysterical|jester|junior|kathy|organ|pipe organ|ralph|superstar|trinoids|whisper|wobble|zarvox|grandma|grandpa|eddy|flo|reed|rocko|sandy|shelley)\b/i;

/** How good a voice sounds, going by what its maker calls it. */
export function voiceScore(v: VoiceLike): number {
  const n = `${v.name} ${v.voiceURI}`.toLowerCase();
  if (TOYS.test(v.name)) return -100;
  let s = 0;
  if (/natural|neural|siri/.test(n)) s += 60;
  if (/premium/.test(n)) s += 55;
  if (/enhanced/.test(n)) s += 40;
  if (/google/.test(n)) s += 30;
  if (/online/.test(n)) s += 5;
  if (/compact|espeak|eloquence/.test(n)) s -= 30;
  if (v.default) s += 10;
  if (v.localService) s += 2;
  return s;
}

const base = (l: string) => l.toLowerCase().replace("_", "-").split("-")[0];

/** Voices for this language, best first. */
export function rankVoices<V extends VoiceLike>(voices: readonly V[], lang: string): V[] {
  const want = lang.toLowerCase().replace("_", "-");
  return voices
    .filter((v) => base(v.lang) === base(want))
    .map((v, i) => ({ v, i, s: voiceScore(v) + (v.lang.toLowerCase().replace("_", "-") === want ? 15 : 0) }))
    .sort((a, b) => b.s - a.s || a.i - b.i)
    .map((x) => x.v);
}

export const chosenVoice = (): string => { try { return localStorage.getItem(KEY) ?? ""; } catch { return ""; } };
export function chooseVoice(uri: string): void {
  try { if (uri) localStorage.setItem(KEY, uri); else localStorage.removeItem(KEY); } catch { /* this visit only */ }
}

const language = () => (typeof navigator !== "undefined" && navigator.language) || "en-US";

export function freeVoices(): SpeechSynthesisVoice[] {
  try { return rankVoices(window.speechSynthesis?.getVoices() ?? [], language()); } catch { return []; }
}

/** Give an utterance its voice. With none known, the device uses its own. */
export function dressVoice(u: SpeechSynthesisUtterance): SpeechSynthesisUtterance {
  const list = freeVoices();
  const pick = list.find((v) => v.voiceURI === chosenVoice()) ?? list[0];
  // A single voice is the device saying "mine": nothing to choose.
  if (pick && list.length > 1) { u.voice = pick; u.lang = pick.lang; }
  return u;
}
