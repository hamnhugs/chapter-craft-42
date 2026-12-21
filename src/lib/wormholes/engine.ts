import { supabase } from "@/integrations/supabase/client";
import type { BookDocument } from "@/types/library";
import { chapterPassages } from "./passages";
import type { FoundPassage, Passage } from "./types";
import type { WorkerRequest } from "./worker";

/**
 * The page's side of the worm's memory: whether it is allowed to read the
 * library, how far it has got, and the way in to its search.
 *
 * Opt-in, per device: reading a library is a 23–46 MB download and minutes of
 * work, and nobody should find that out from their battery.
 */

export type LibraryReading =
  | { state: "off" }
  | { state: "starting"; percent: number }
  | { state: "reading"; done: number; total: number }
  | { state: "ready"; books: number; withoutText: number }
  | { state: "failed"; message: string };

const ON_KEY = "cc_wormholes";
let status: LibraryReading = { state: "off" };
const listeners = new Set<() => void>();
function set(next: LibraryReading) {
  status = next;
  listeners.forEach((l) => l());
}

export const libraryReading = {
  subscribe: (l: () => void) => { listeners.add(l); return () => { listeners.delete(l); }; },
  get: () => status,
};

export function wormholesOn(): boolean {
  try { return localStorage.getItem(ON_KEY) === "1"; } catch { return false; }
}
/** The account whose library is being read. */
export const libraryOwner = (): string => latest?.uid ?? "";
/** Is there an index worth searching right now? Gates Chat's tool. */
export function librarySearchReady(): boolean {
  return status.state === "ready" && status.books > 0;
}

// ── The worker ────────────────────────────────────────────────────────────

let worker: Worker | null = null;
let seq = 0;
const pending = new Map<number, { ok: (v: unknown) => void; no: (e: Error) => void }>();

function getWorker(): Worker {
  if (worker) return worker;
  worker = new Worker(new URL("./worker.ts", import.meta.url), { type: "module", name: "bookworm-library" });
  worker.onmessage = (e: MessageEvent<{ id?: number; result?: unknown; error?: string; progress?: number }>) => {
    const d = e.data;
    if (d.progress != null) {
      if (status.state === "starting") set({ state: "starting", percent: d.progress });
      return;
    }
    const p = pending.get(d.id ?? -1);
    if (!p) return;
    pending.delete(d.id!);
    if (d.error != null) p.no(new Error(d.error)); else p.ok(d.result);
  };
  worker.onerror = () => stopWorker("The library reader stopped. Reload the app to start it again.");
  return worker;
}
function stopWorker(why: string) {
  worker?.terminate();
  worker = null;
  for (const p of pending.values()) p.no(new Error(why));
  pending.clear();
}
type Ask = WorkerRequest extends infer R ? (R extends { id: number } ? Omit<R, "id"> : never) : never;
function ask<T>(req: Ask): Promise<T> {
  const id = ++seq;
  return new Promise<T>((ok, no) => {
    pending.set(id, { ok: ok as (v: unknown) => void, no });
    getWorker().postMessage({ ...req, id });
  });
}

// ── Reading the library ───────────────────────────────────────────────────

/** Where chapter text comes from. The lab swaps in its own. */
export type TextLoader = (uid: string, chapterIds: string[]) => Promise<Map<string, string>>;
const fromSupabase: TextLoader = async (uid, chapterIds) => {
  const { data, error } = await supabase.from("chapters").select("id, text_content").in("id", chapterIds).eq("user_id", uid);
  if (error) throw new Error(error.message);
  return new Map(((data ?? []) as Array<{ id: string; text_content: string | null }>).map((r) => [r.id, r.text_content ?? ""]));
};
let loadText: TextLoader = fromSupabase;
export function setTextLoader(l: TextLoader | null): void { loadText = l ?? fromSupabase; }

/** The books most likely to matter first: same shelf as the open book, then
 *  the newest. */
export function readingOrder(books: readonly BookDocument[], openId: string | null): BookDocument[] {
  const shelves = new Set(books.find((b) => b.id === openId)?.folderIds ?? []);
  const near = (b: BookDocument) => (b.folderIds.some((s) => shelves.has(s)) ? 0 : 1);
  return [...books].sort((a, b) => near(a) - near(b) || b.addedAt - a.addedAt);
}

const visible = () => new Promise<void>((go) => {
  if (typeof document === "undefined" || document.visibilityState === "visible") return go();
  const on = () => { if (document.visibilityState === "visible") { document.removeEventListener("visibilitychange", on); go(); } };
  document.addEventListener("visibilitychange", on);
});

let run = 0;
let lastKey = "";

/** Bring the index in step with the library. Safe to call on every change of
 *  the book list: it starts over only when the set of chapters changed. */
export async function readLibrary(uid: string, books: readonly BookDocument[], openId: string | null): Promise<void> {
  if (!wormholesOn()) return;
  const chapters = books.flatMap((b) => b.chapters.map((c) => ({ bookId: b.id, chapterId: c.id })));
  const key = `${uid}|${chapters.map((c) => c.chapterId).sort().join()}`;
  if (key === lastKey && status.state !== "failed" && status.state !== "off") return;
  lastKey = key;
  const mine = ++run;
  const current = () => mine === run;
  try {
    if (status.state !== "ready") set({ state: "starting", percent: 0 });
    const have = new Set(await ask<string[]>({ op: "open", uid, chapters }));
    if (!current()) return;
    const todo = readingOrder(books, openId).flatMap((b) => b.chapters.filter((c) => !have.has(c.id)).map((c) => ({ b, c })));
    const total = chapters.length;
    let done = total - todo.length;
    if (todo.length) {
      await ask({ op: "model" });
      if (!current()) return;
      set({ state: "reading", done, total });
      // A phone rests as long as it works; a computer barely needs to.
      const rest = window.matchMedia?.("(pointer: coarse)").matches ? 0.6 : 0.15;
      for (let i = 0; i < todo.length; i += 6) {
        const part = todo.slice(i, i + 6);
        const texts = await loadText(uid, part.map((x) => x.c.id));
        for (const { b, c } of part) {
          await visible();
          if (!current()) return;
          const passages: Passage[] = chapterPassages(b.id, c, texts.get(c.id) ?? "");
          await ask({ op: "add", uid, bookId: b.id, chapterId: c.id, passages, rest });
          if (!current()) return;
          set({ state: "reading", done: ++done, total });
        }
      }
    }
    set({ state: "ready", books: books.filter((b) => b.chapters.length).length, withoutText: books.filter((b) => !b.chapters.length).length });
  } catch (e) {
    if (!current()) return;
    console.error("Bookworm could not read the library:", e);
    lastKey = "";
    set({ state: "failed", message: "I couldn't finish reading your library. Check your connection and try again." });
  }
}

let latest: { uid: string; books: readonly BookDocument[]; openId: string | null } | null = null;
/** The app hands over the library whenever it changes (LibraryReader). */
export function syncLibrary(uid: string, books: readonly BookDocument[], openId: string | null): void {
  latest = { uid, books, openId };
  void readLibrary(uid, books, openId);
}

/** Start, or try again after a failure. */
export function turnOn(): void {
  try { localStorage.setItem(ON_KEY, "1"); } catch { /* storage blocked */ }
  lastKey = "";
  if (latest) void readLibrary(latest.uid, latest.books, latest.openId);
}

/** Off means gone: the index is deleted from the device. */
export async function turnOff(uid: string): Promise<void> {
  try { localStorage.removeItem(ON_KEY); } catch { /* nothing stored */ }
  run++;
  lastKey = "";
  set({ state: "off" });
  try { await ask({ op: "forget", uid }); } catch { /* nothing to forget */ }
  stopWorker("Turned off");
}

/** Get the model out of storage before it is needed. */
export function warmUp(): void {
  if (status.state === "ready") ask({ op: "model" }).catch(() => { /* the search will say */ });
}

// ── Search ────────────────────────────────────────────────────────────────

export function searchByMeaning(
  sentences: string[],
  opts: { exceptBook?: string; onlyBooks?: string[]; limit: number; perBook: number },
): Promise<FoundPassage[][]> {
  return ask({ op: "search", sentences, ...opts });
}
