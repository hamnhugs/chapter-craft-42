// Opens the walkthrough from anywhere, and carries what outlives it: the
// first book on its way in, and the ready-made questions waiting in Chat.
// Its own small module so callers don't import the walkthrough itself.
import { useSyncExternalStore } from "react";

/** The three things a new reader does. The walkthrough works out which is
 *  next from what is already done; nobody has to find their place. */
export type SetupStep = "connect" | "brain" | "book";

/** `free`: the first questions are on the house (lib/starter.ts), so there is
 *  nothing to sign in to and nothing to pick. */
export interface SetupFacts { connected: boolean; hasModel: boolean; hasBook: boolean; free?: boolean }

/** Which walkthrough: Simple has no keys, companies or models in it at all;
 *  Advanced starts with a sign-in or a key, then a model. */
export type SetupPath = "simple" | "advanced";

/** The steps each one has. Nothing chosen yet shows the short one. */
export const pathSteps = (path: SetupPath | null): readonly SetupStep[] =>
  path === "advanced" ? ["connect", "brain", "book"] : ["connect", "book"];

/** Ask Simple or Advanced? Only someone with nothing that answers, and not
 *  when a sign-in was what they came for. */
export const asksPath = (o: { connected: boolean; asked: SetupStep | null; path: SetupPath | null }): boolean =>
  !o.connected && o.asked !== "connect" && o.path === null;

/** The first thing not done yet, or null when all three are. */
export function nextSetupStep(f: SetupFacts): SetupStep | null {
  if (f.free) return f.hasBook ? null : "book";
  if (!f.connected) return "connect";
  if (!f.hasModel) return "brain";
  return f.hasBook ? null : "book";
}

/** A step can be opened when the ones it stands on are done. */
export function canOpenStep(step: SetupStep, f: SetupFacts): boolean {
  return step === "connect" || (step === "book" && !!f.free) || (f.connected && (step === "brain" || f.hasModel));
}

/** Where to open: the step asked for if it can be, else the first one left. */
export function openingStep(asked: SetupStep | null, f: SetupFacts): SetupStep {
  return asked && canOpenStep(asked, f) ? asked : nextSetupStep(f) ?? (f.connected ? "brain" : "connect");
}

function store<T>(initial: T) {
  let state = initial;
  const subs = new Set<() => void>();
  const get = () => state;
  return {
    get,
    set: (next: T) => { state = next; subs.forEach((f) => f()); },
    use: () => useSyncExternalStore((f) => { subs.add(f); return () => { subs.delete(f); }; }, get, get),
  };
}

const setup = store<{ open: boolean; step: SetupStep | null }>({ open: false, step: null });
export const openSetup = (step: SetupStep | null = null) => setup.set({ open: true, step });
export const closeSetup = () => setup.set({ open: false, step: null });
export const useSetup = setup.use;
export const isSetupOpen = () => setup.get().open;

// ── The first book ─────────────────────────────────────────────────────────
// The Library owns uploading (titles, covers, EPUB, retries). The walkthrough
// hands it the files and watches.

export type FirstBook =
  | { phase: "none" }
  | { phase: "handed"; files: File[] }
  | { phase: "reading"; name: string }
  | { phase: "ready"; bookId: string; title: string }
  | { phase: "failed"; why: string };

const first = store<FirstBook>({ phase: "none" });
export const firstBook = { get: first.get, set: first.set };
export const useFirstBook = first.use;

// ── Ready-made questions ───────────────────────────────────────────────────

export interface Starters { title: string | null; questions: string[] }
const starters = store<Starters | null>(null);
export const setStarters = starters.set;
export const useStarters = starters.use;

/** A message couldn't be sent because there is nothing to answer it yet. The
 *  walkthrough is already open; the words go back in the box. */
export class NotSetUpError extends Error {
  constructor() { super("Not set up yet"); this.name = "NotSetUpError"; }
}
