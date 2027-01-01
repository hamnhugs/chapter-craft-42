import type { Voice } from "./score";

/** A typeface per voice. `k` evens out how big each one looks at the same
 *  size, so a word can change voice without the line changing height. */
export const VOICE_FACE: Record<Exclude<Voice, "plain">, { family: string; css: string; weight: number; k: number; fallback: string }> = {
  hand: { family: "Caveat", css: "Caveat:wght@600", weight: 600, k: 1.24, fallback: "cursive" },
  shout: { family: "Anton", css: "Anton", weight: 400, k: 1.0, fallback: "Impact, sans-serif" },
  elegant: { family: "Limelight", css: "Limelight", weight: 400, k: 0.96, fallback: "serif" },
  machine: { family: "Special Elite", css: "Special+Elite", weight: 400, k: 1.0, fallback: "monospace" },
  comic: { family: "Bangers", css: "Bangers", weight: 400, k: 1.14, fallback: "fantasy" },
  spooky: { family: "Creepster", css: "Creepster", weight: 400, k: 1.14, fallback: "fantasy" },
  pixel: { family: "Silkscreen", css: "Silkscreen", weight: 400, k: 0.84, fallback: "monospace" },
  gothic: { family: "UnifrakturCook", css: "UnifrakturCook:wght@700", weight: 700, k: 1.16, fallback: "serif" },
  west: { family: "Rye", css: "Rye", weight: 400, k: 0.92, fallback: "serif" },
  kid: { family: "Gochi Hand", css: "Gochi+Hand", weight: 400, k: 1.16, fallback: "cursive" },
  future: { family: "Orbitron", css: "Orbitron:wght@700", weight: 700, k: 0.9, fallback: "sans-serif" },
  chisel: { family: "Cinzel", css: "Cinzel:wght@700", weight: 700, k: 0.98, fallback: "serif" },
};

/** All of them, one after another in quiet moments, so that by the second
 *  reply a word can arrive already in costume. About 250 KB, once. */
let warmed = false;
export function warmVoices(): void {
  if (warmed || (navigator as { connection?: { saveData?: boolean } }).connection?.saveData) return;
  warmed = true;
  const queue = Object.keys(VOICE_FACE) as Voice[];
  const next = () => { const v = queue.shift(); if (v) void loadVoice(v).then(() => setTimeout(next, 120)); };
  next();
}

const asked = new Map<Voice, Promise<boolean>>();
const ready = new Set<Voice>();
export const voiceReady = (v: Voice): boolean => v === "plain" || ready.has(v);

/** Fetch a voice the first time a word uses it. The whole latin face, never
 *  Google's "just these letters" form, which would tell Google the words. */
export function loadVoice(v: Voice): Promise<boolean> {
  if (v === "plain") return Promise.resolve(true);
  const had = asked.get(v);
  if (had) return had;
  const face = VOICE_FACE[v];
  const p = new Promise<boolean>((done) => {
    const link = document.createElement("link");
    link.rel = "stylesheet";
    link.href = `https://fonts.googleapis.com/css2?family=${face.css}&display=swap`;
    const late = setTimeout(() => done(false), 6000);
    link.onload = () => { document.fonts.load(`${face.weight} 20px "${face.family}"`).then((f) => { clearTimeout(late); if (f.length) ready.add(v); done(f.length > 0); }, () => done(false)); };
    link.onerror = () => { clearTimeout(late); asked.delete(v); done(false); };
    document.head.appendChild(link);
  });
  asked.set(v, p);
  return p;
}
