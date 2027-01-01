import { useSyncExternalStore } from "react";
import { parseDirection, parseLettering, type Direction, type WordAct } from "./score";
import { parseFlick, type Flick } from "./flick";
import { reducedMotion } from "@/components/themes/roomPointer";

/**
 * What the crew decided, per message, and who is allowed to move.
 *
 * Kept on this device beside the chat, not in it: the saved message stays the
 * words Bookworm wrote. Old replies come back wearing their colours, standing
 * still; the film waits for a tap.
 */
export interface Performance {
  direction: Direction | null;
  words: WordAct[];
  flick: Flick | null;
  /** Bookworm's sticker on what the PERSON said. */
  react: string | null;
  /** A film is being drawn right now. */
  drawing: boolean;
  /** Happening now, as opposed to remembered. */
  live: boolean;
}
const NOTHING: Performance = { direction: null, words: [], flick: null, react: null, drawing: false, live: false };

let KEY = "cc-living-bubbles";
const KEEP = 60;
type Saved = { id: string; d?: unknown; w?: unknown; f?: unknown; r?: string | null };

const perf = new Map<string, Performance>();
const listeners = new Map<string, Set<() => void>>();
/** The film as the model wrote it, for saving: the parsed one is ten times bigger. */
const rawFlicks = new Map<string, unknown>();
let loaded = false;

function load(): void {
  if (loaded) return;
  loaded = true;
  try {
    for (const s of JSON.parse(localStorage.getItem(KEY) || "[]") as Saved[]) {
      if (!s?.id || perf.has(s.id)) continue;
      // Read back through the same gate as fresh answers: storage is not trusted.
      const d = s.d ? parseDirection(s.d) : null;
      perf.set(s.id, { ...NOTHING, direction: d, words: parseLettering({ words: s.w }).words, flick: s.f ? parseFlick(s.f) : null, react: s.r ? parseDirection({ sticker: s.r })?.sticker ?? null : null });
      if (s.f) rawFlicks.set(s.id, s.f);
    }
  } catch { /* nothing kept */ }
}

let saveTimer: ReturnType<typeof setTimeout> | null = null;
function save(): void {
  if (saveTimer) return;
  saveTimer = setTimeout(() => { saveTimer = null; write(); }, 800);
}
function write(): void {
  let all: Saved[] = [...perf].filter(([, p]) => p.direction || p.words.length || p.react).map(([id, p]) => ({ id, d: p.direction ?? undefined, w: p.words.length ? p.words : undefined, f: rawFlicks.get(id), r: p.react ?? undefined })).slice(-KEEP);
  // Full storage: the oldest half goes, never the chat's own settings.
  while (all.length) { try { localStorage.setItem(KEY, JSON.stringify(all)); return; } catch { all = all.slice(Math.ceil(all.length / 2)); } }
}

/** Told when the chat is emptied or changes hands, before it is. */
const resets = new Set<() => void>();
export const onReset = (f: () => void): void => { resets.add(f); };

/** How far a reply had got, and which words have had their moment, for when its
 *  bubble is rebuilt half way through (another tab and back). */
const memory = new Map<string, { shown: number; played: Set<string> }>();
export function stageMemory(id: string | undefined): { shown: number; played: Set<string> } {
  let m = id ? memory.get(id) : undefined;
  if (!m) { m = { shown: 0, played: new Set() }; if (id) { memory.set(id, m); if (memory.size > 80) memory.delete(memory.keys().next().value!); } }
  return m;
}

export const performances = {
  get(id: string | undefined): Performance { load(); return (id && perf.get(id)) || NOTHING; },
  set(id: string, change: Partial<Performance>, rawFlick?: unknown): void {
    load();
    const next = { ...(perf.get(id) ?? NOTHING), ...change };
    perf.delete(id); perf.set(id, next);
    if (rawFlick) rawFlicks.set(id, rawFlick);
    listeners.get(id)?.forEach((l) => l());
    save();
  },
  subscribe(id: string | undefined, l: () => void): () => void {
    if (!id) return () => {};
    const s = listeners.get(id) ?? new Set();
    s.add(l); listeners.set(id, s);
    return () => { s.delete(l); if (!s.size) listeners.delete(id); };
  },
  /** Films and asides lately shown, so the crew can call back to a joke
   *  instead of telling it again. */
  past(): string[] {
    load();
    const out: string[] = [];
    for (const p of [...perf.values()].slice(-10)) { if (p.flick) out.push(`film: ${p.flick.title}`); if (p.direction?.clip) out.push(`clip: ${p.direction.clip}`); if (p.direction?.aside) out.push(`aside: ${p.direction.aside}`); }
    return out.slice(-6);
  },
  /** Each account keeps its own: an aside quotes what was said. */
  /** Chat left the screen: coming back finds it all standing where it stood. */
  settle(): void { for (const [id, p] of perf) if (p.live) { perf.set(id, { ...p, live: false }); listeners.get(id)?.forEach((l) => l()); } },
  setUser(uid: string | null): void {
    const key = uid ? `cc-living-bubbles:${uid}` : "cc-living-bubbles";
    if (key === KEY) return;
    if (saveTimer) { clearTimeout(saveTimer); saveTimer = null; write(); }
    resets.forEach((f) => f());
    KEY = key; loaded = false; perf.clear(); rawFlicks.clear();
    listeners.forEach((s) => s.forEach((l) => l()));
  },
  clear(): void { resets.forEach((f) => f()); if (saveTimer) clearTimeout(saveTimer); saveTimer = null; perf.clear(); rawFlicks.clear(); listeners.forEach((s) => s.forEach((l) => l())); try { localStorage.removeItem(KEY); } catch { /* fine */ } },
};

export function usePerformance(id: string | undefined): Performance {
  return useSyncExternalStore((l) => performances.subscribe(id, l), () => performances.get(id));
}

// ---- how much of it ------------------------------------------------------------
/** full: everything. calm: the same colours, letters and stickers, standing
 *  still. off: plain bubbles, and no extra AI calls. */
export type ExpressionLevel = "full" | "calm" | "off";
const LEVEL_KEY = "chat_expression";
const levelListeners = new Set<() => void>();
const readLevel = (): ExpressionLevel | null => { try { const v = localStorage.getItem(LEVEL_KEY); return v === "full" || v === "calm" || v === "off" ? v : null; } catch { return null; } };
let level: ExpressionLevel | null = readLevel();
export const expressionLevel = {
  /** Never chosen: the device's own "less motion" setting decides. */
  get: (): ExpressionLevel => level ?? (reducedMotion() ? "calm" : "full"),
  set(v: ExpressionLevel): void { level = v; try { localStorage.setItem(LEVEL_KEY, v); } catch { /* this session */ } levelListeners.forEach((l) => l()); },
  subscribe(l: () => void): () => void { levelListeners.add(l); return () => { levelListeners.delete(l); }; },
};
if (typeof window !== "undefined") window.addEventListener("storage", (e) => { if (e.key === LEVEL_KEY) { level = readLevel(); levelListeners.forEach((l) => l()); } });
export const useExpressionLevel = (): ExpressionLevel => useSyncExternalStore(expressionLevel.subscribe, expressionLevel.get);

// ---- what the voice is on ---------------------------------------------------------
export interface SpokenCue { bubble: string; text: string; at: number; rate: number }
let cue: SpokenCue | null = null;
const cueListeners = new Set<() => void>();
export const spokenCue = {
  get: () => cue,
  set(c: SpokenCue | null): void { if (c?.bubble === cue?.bubble && c?.text === cue?.text) return; cue = c; cueListeners.forEach((l) => l()); },
  subscribe(l: () => void): () => void { cueListeners.add(l); return () => { cueListeners.delete(l); }; },
};
