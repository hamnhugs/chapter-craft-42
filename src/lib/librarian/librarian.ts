import { bookContextStore, selectContextBooks } from "@/lib/chatBooks";
import type { BookFolder } from "@/lib/bookFolders";
import { recordSpend } from "@/lib/modelSpend";
import { nvidiaNoThinkingBody } from "@/lib/nvidiaCatalog";
import { isUnfinishedPaper } from "@/lib/paperBook";
import { NO_MODEL_MESSAGE, modelProvider, providerConfigured, providerKey, providerLabel, resolveModel } from "@/lib/providers/registry";
import type { FinishReason } from "@/lib/providers/types";
import { isBatchOnlyModel, isEmbeddingModel } from "@/lib/utils";
import type { BookDocument } from "@/types/library";
import { changeForNew, changeFrom, HalfDone, HANDS_OFF, isNothing, LIBRARIAN_FROM, make, ShelvesChanged, takeBack, type Change, type Done } from "./change";
import { memory } from "./memory";
import { placeBooks, planShelves, shelvesFor, sortLibrary, type Ask, type PlannedShelf, type ShelfNow } from "./sort";

// The librarian at work: one job at a time, in one tab, watched from anywhere.
//   tidy  the whole library: once by itself, after that only when asked
//   file  books that have no shelf yet; nothing already shelved moves

/** Fewer books than this need no arranging. */
export const WORTH_SORTING = 6;
const REST_MS = 60 * 60_000;
/** Tidies it may begin without being asked, over all devices. Each costs money. */
const TRIES = 2;

export interface Settings { model: string; placeModel?: string; keys: { apiKey?: string; geminiApiKey?: string; nvidiaKeyLast4?: string } }
export interface Hands {
  uid: string;
  settings: Settings;
  getBooks: () => BookDocument[];
  getShelves: () => BookFolder[];
  /** Read shelves and what stands on them again. False when that failed. */
  refreshShelves: () => Promise<boolean>;
  /** Give Chat these books in place of the shelf it had. */
  loadBooks: (ids: string[]) => Promise<unknown>;
}
export type Work =
  | { at: "rest"; error?: string }
  | { at: "looking" | "planning" | "placing" | "moving"; done: number; total: number; job: "tidy" | "file" | "undo" };
export interface Outcome { ok: boolean; said: string; change?: Done; /** Book id to the name of its shelf. */ filed?: Map<string, string> }

/** Can this model do the job? Null, or why not. */
export function cannot(s: Settings): string | null {
  if (!s.model) return NO_MODEL_MESSAGE;
  for (const m of [s.model, s.placeModel || s.model]) {
    const p = modelProvider(m);
    if (!providerConfigured(p, s.keys)) return `Add your ${providerLabel(p)} key in Settings first.`;
    if (isEmbeddingModel(m) || isBatchOnlyModel(m)) return "Pick a chat model in Settings first. This one cannot answer live.";
  }
  return null;
}

function asker(model: string, s: Settings, uid: string, signal: AbortSignal): Ask {
  const { adapter, provider, localId } = resolveModel(model);
  return async (system, user, maxTokens) => {
    for (let room = maxTokens; ; room *= 2) {
      let finish: FinishReason | undefined;
      const reply = await adapter.completeChat({
        model: localId, maxTokens: room, signal, apiKey: providerKey(provider, s.keys),
        extraBody: provider === "nvidia" ? nvidiaNoThinkingBody(localId) : undefined,
        messages: [{ role: "system", content: system }, { role: "user", content: user }],
        onMeta: (m) => { finish = m.finish; if (m.usage && provider !== "house") recordSpend(uid, model, `librarian-${crypto.randomUUID()}`, m.usage); },
      });
      // A reply cut short once gets more room; a second time it is used as it is.
      if (finish !== "length" || room > maxTokens) return reply;
    }
  };
}

/** Books the librarian may look at: finished ones. */
const sortable = (b: BookDocument) => !isUnfinishedPaper(b);
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

const REST = "cc_librarian_rest";
const ASKED = "cc_librarian_asked";
/** What is known about a book itself. Not its chapters: those load later. */
const gist = (b: BookDocument) => `${b.title}|${(b.summary || "").slice(0, 60)}`.slice(0, 120);
const readAsked = (): [string, string][] => { try { const v = JSON.parse(localStorage.getItem(ASKED) || "[]"); return Array.isArray(v) ? v : []; } catch { return []; } };

class Librarian {
  private work: Work = { at: "rest" };
  private listeners = new Set<() => void>();
  private stopper: AbortController | null = null;
  private tired = Number((() => { try { return localStorage.getItem(REST); } catch { return 0; } })()) || 0;
  /** What each unplaced book looked like when it was last asked about. It is
   *  asked about again only once there is more to go on. */
  private asked = new Map<string, string>(readAsked());
  /** Loose books already looked at together for a new shelf. */
  private triedTogether = "";

  subscribe = (f: () => void) => { this.listeners.add(f); return () => { this.listeners.delete(f); }; };
  get = () => this.work;
  private set(w: Work) { this.work = w; this.listeners.forEach((f) => f()); }
  get busy() { return this.work.at !== "rest"; }
  /** After a failure it does not try again by itself for a while. Kept on the
   *  device and set before the work starts, so closing the app in the middle,
   *  or a second window, does not pay for the same work again. */
  get resting() { let v = this.tired; try { v = Math.max(v, Number(localStorage.getItem(REST)) || 0); } catch { /* this visit only */ } return Date.now() < v; }
  private rest(until: number) { this.tired = until; try { localStorage.setItem(REST, String(until)); } catch { /* this visit only */ } }
  /** May it still begin a whole tidy by itself? */
  get mayBegin() { return memory.get().tries < TRIES; }
  stop = () => this.stopper?.abort();
  forgetFailures() { this.rest(0); this.asked.clear(); this.triedTogether = ""; }
  private noteAsked(books: BookDocument[]) {
    for (const b of books) this.asked.set(b.id, gist(b));
    try { localStorage.setItem(ASKED, JSON.stringify([...this.asked].slice(-300))); } catch { /* asked again next time */ }
  }

  /** Has it arranged this library before, here or on another device? */
  started(shelves: BookFolder[]) { return !!memory.get().started || shelves.some((s) => s.sort_index >= LIBRARIAN_FROM); }
  /** Was it asked, on any device, to leave the shelves alone? */
  handsOff(shelves: BookFolder[]) { return !memory.get().started && shelves.some((s) => s.sort_index === HANDS_OFF); }
  /** Books waiting for a shelf that are worth asking about (again). */
  waiting(books: BookDocument[]) {
    const hands = new Set(memory.get().hands);
    return books.filter((b) => sortable(b) && b.folderIds.length === 0 && !hands.has(b.id) && this.asked.get(b.id) !== gist(b));
  }

  tidy = (h: Hands) => this.job(h, "tidy", (signal) => this.tidyNow(h, signal, false));
  /** The one it does without being asked. */
  tidyFirst = (h: Hands) => this.job(h, "tidy", (signal) => this.tidyNow(h, signal, true));
  file = (h: Hands) => this.job(h, "file", (signal) => this.fileNow(h, signal));
  undo = (h: Hands, d?: Done) => this.job(h, "undo", async () => {
    const change = d ?? memory.get().undo;
    if (!change) return { ok: false, said: "There is nothing to put back." };
    this.set({ at: "moving", done: 0, total: 0, job: "undo" });
    await this.freeChat(h, change);
    await takeBack(h.uid, change, !d);
    // Putting a tidy back is also saying "don't": it waits until asked.
    if (d) for (const [book] of d.add) memory.byHand({ book });
    else memory.change({ undo: null, last: null, on: false }, h.uid);
    memory.note(d ? "Taken back." : "Everything put back as it was.");
    return { ok: true, said: d ? "Taken back." : "Your shelves are back as they were. The librarian is switched off." };
  });

  private async job(h: Hands, job: "tidy" | "file" | "undo", run: (signal: AbortSignal) => Promise<Outcome>): Promise<Outcome> {
    if (this.busy) return { ok: false, said: "The librarian is already at work." };
    this.stopper = new AbortController();
    const { signal } = this.stopper;
    this.set({ at: "looking", done: 0, total: 0, job });
    const whole = async (): Promise<Outcome> => {
      if (job !== "undo") this.rest(Date.now() + REST_MS);
      await this.look(h);
      const out = await run(signal);
      await h.refreshShelves();
      if (job !== "undo") this.rest(0);
      return out;
    };
    try {
      const locks = typeof navigator === "undefined" ? undefined : navigator.locks;
      const out = locks ? await locks.request("cc-librarian", { ifAvailable: true }, (l) => (l ? whole() : { ok: false, said: "The librarian is already at work in another tab." })) : await whole();
      this.set({ at: "rest" });
      return out as Outcome;
    } catch (e) {
      const stopped = signal.aborted;
      const said = stopped ? "Stopped. Nothing was moved." : e instanceof Error ? e.message : "The librarian could not finish.";
      if (!stopped) { console.warn("Librarian:", e); void h.refreshShelves(); }
      // Another device got there first is not a failure, only bad timing.
      if (job !== "undo") this.rest(Date.now() + (e instanceof ShelvesChanged ? 60_000 : REST_MS));
      if (stopped && job === "tidy") memory.change({ tries: TRIES }, h.uid); // told to stop: wait to be asked
      this.set({ at: "rest", error: stopped ? undefined : said });
      return { ok: false, said };
    } finally { this.stopper = null; }
  }

  /** Shelves and hand-made choices as they are now, on every device. */
  private async look(h: Hands) {
    if (!(await memory.known(h.uid)) || !(await h.refreshShelves())) throw new Error("Your shelves could not be read. Check the connection and try again.");
  }

  /** A shelf Chat has loaded keeps giving Chat the same books, whatever happens to the shelf. */
  private async freeChat(h: Hands, c: Change) {
    bookContextStore.init(h.uid);
    const sel = bookContextStore.get();
    if (!sel.shelfId) return;
    if (![...c.add, ...c.remove].some(([, s]) => s === sel.shelfId) && !c.retire.some((r) => r.id === sel.shelfId) && !(c as Done).create.some((s) => s.id === sel.shelfId)) return;
    await h.loadBooks(selectContextBooks(h.getBooks(), sel, null).map((b) => b.id));
  }

  private async apply(h: Hands, c: Change, signal: AbortSignal, wayBack?: (d: Done) => void): Promise<Done> {
    if (signal.aborted) throw new DOMException("Stopped", "AbortError");
    const expected = h.getShelves().map((s) => s.id);
    this.set({ at: "moving", done: 0, total: c.add.length, job: (this.work as { job?: "tidy" | "file" }).job ?? "tidy" });
    const before = h.getBooks();
    const done = await make(h.uid, c, expected, wayBack);
    // Chat's books are fixed from what stood there before the move.
    try { await this.freeChat({ ...h, getBooks: () => before }, c); } catch (e) { console.warn("Chat kept its old shelf:", e); }
    return done;
  }

  /** Shelves the reader has a hand in. They are kept whole. */
  private ownShelves(books: BookDocument[], shelves: BookFolder[], hands: ReadonlySet<string>) {
    const m = memory.get();
    return new Set([...m.own, ...books.filter((b) => hands.has(b.id)).flatMap((b) => b.folderIds)].filter((id) => shelves.some((s) => s.id === id)));
  }

  private async tidyNow(h: Hands, signal: AbortSignal, auto: boolean): Promise<Outcome> {
    const no = cannot(h.settings);
    if (no) throw new Error(no);
    const m = memory.get();
    // Another window or device may have done it a moment ago.
    if (auto && (!m.on || !this.mayBegin || this.started(h.getShelves()))) return { ok: true, said: "" };
    const all = h.getBooks().filter(sortable), shelves = h.getShelves();
    const stood = new Map(h.getBooks().map((b) => [b.id, [...b.folderIds].sort().join()]));
    const hands = new Set(m.hands), own = this.ownShelves(h.getBooks(), shelves, hands);
    const books = all.filter((b) => !hands.has(b.id));
    if (books.length < 2) return { ok: false, said: "There are not enough books to arrange yet." };
    const now: ShelfNow[] = shelves.filter((s) => !m.personal.includes(s.id)).map((s) => {
      const on = all.filter((b) => b.folderIds.includes(s.id));
      return { id: s.id, name: s.name, books: on.length, titles: on.slice(0, 4).map((b) => b.title), own: own.has(s.id) };
    });
    memory.change(auto ? (x) => ({ tries: x.tries + 1 }) : { on: true }, h.uid);
    const think = asker(h.settings.model, h.settings, h.uid, signal), place = asker(h.settings.placeModel || h.settings.model, h.settings, h.uid, signal);
    const sorted = await sortLibrary(books, now, (sys, user, max) => (sys.startsWith("You are a professional") ? think : place)(sys, user, max), {
      onPhase: (at, done, total) => this.set({ at, done, total, job: "tidy" }),
    });
    if (sorted.unsure.length > Math.max(3, books.length * 0.3)) throw new Error(`The model could not place ${sorted.unsure.length} of ${books.length} books, so nothing was moved. A stronger Chat model should manage.`);
    sorted.personal = [...new Set([...sorted.personal, ...m.personal])];
    // The reader may have moved things while it was thinking, here or on
    // another device: theirs counts.
    await this.look(h);
    const live = h.getBooks(), rows = h.getShelves();
    const handsNow = new Set([...memory.get().hands, ...live.filter((b) => stood.has(b.id) && stood.get(b.id) !== [...b.folderIds].sort().join()).map((b) => b.id)]);
    const ownNow = this.ownShelves(live, rows, handsNow);
    for (const s of rows) if (shelves.find((o) => o.id === s.id)?.name !== s.name) ownNow.add(s.id);
    const change = changeFrom(sorted, live.filter(sortable), rows, ownNow, handsNow);
    const count = sorted.shelves.length;
    const stamp = new Date().toISOString();
    const unsure = new Set(sorted.unsure);
    this.noteAsked(books.filter((b) => unsure.has(b.id)));
    if (isNothing(change)) {
      memory.change({ started: m.started ?? stamp, personal: sorted.personal }, h.uid);
      return { ok: true, said: "Every book is already where it belongs." };
    }
    const last = { at: stamp, books: sorted.home.size, shelves: count, before: shelves.length };
    const old = memory.get();
    let done: Done;
    try {
      done = await this.apply(h, change, signal, (d) => memory.change((x) => ({ started: x.started ?? stamp, personal: sorted.personal, undo: d, last }), h.uid));
    } catch (e) {
      // Taken back: as if nothing happened. If that failed too, the way back is kept.
      if (!(e instanceof HalfDone)) memory.change({ started: old.started, undo: old.undo, last: old.last }, h.uid);
      throw e;
    }
    const said = `Sorted ${plural(sorted.home.size, "book")} onto ${plural(count, "shelf", "shelves")}.`;
    memory.note(said, undefined, h.uid);
    return { ok: true, said, change: done };
  }

  private async fileNow(h: Hands, signal: AbortSignal): Promise<Outcome> {
    const no = cannot(h.settings);
    if (no) throw new Error(no);
    const m = memory.get();
    const all = h.getBooks(), loose = this.waiting(all), shelves = h.getShelves();
    if (loose.length === 0) return { ok: true, said: "Every book has a shelf." };
    const open = shelves.filter((s) => !m.personal.includes(s.id));
    const plan: PlannedShelf[] = open.map((s) => ({ id: s.id, name: s.name, holds: all.filter((b) => b.folderIds.includes(s.id)).slice(0, 4).map((b) => b.title.slice(0, 50)).join("; ") }));
    const think = asker(h.settings.model, h.settings, h.uid, signal), place = asker(h.settings.placeModel || h.settings.model, h.settings, h.uid, signal);
    this.set({ at: "placing", done: 0, total: loose.length, job: "file" });
    const home = await placeBooks(loose, plan, place, { tick: (done) => this.set({ at: "placing", done, total: loose.length, job: "file" }) });
    this.noteAsked(loose.filter((b) => !home.has(b.id)));

    // Books that fit nowhere are a new shelf once there are enough of them.
    const hands = new Set(m.hands);
    const left = all.filter((b) => sortable(b) && b.folderIds.length === 0 && !hands.has(b.id) && !home.has(b.id));
    const key = left.map((b) => b.id).sort().join();
    const made: { name: string; books: string[] }[] = [];
    if (left.length >= 4 && key !== this.triedTogether) {
      this.triedTogether = key;
      const now: ShelfNow[] = open.map((s) => ({ id: s.id, name: s.name, books: 0, titles: [], own: true }));
      try {
        const fresh = (await planShelves(left, now, think, Math.max(1, Math.min(shelvesFor(left.length), Math.floor(left.length / 3))))).shelves.filter((s) => !s.own);
        const where = await placeBooks(left, fresh, place);
        fresh.forEach((s, i) => made.push({ name: s.name, books: left.filter((b) => where.get(b.id) === i).map((b) => b.id) }));
      } catch (e) { if (signal.aborted) throw e; /* they wait for company */ }
    }
    // Whatever the reader moved, filed or deleted meanwhile is theirs.
    await this.look(h);
    const still = new Set(h.getBooks().filter((b) => b.folderIds.length === 0 && !memory.get().hands.includes(b.id)).map((b) => b.id));
    const there = new Set(h.getShelves().map((s) => s.id));
    const placed = new Map([...home].filter(([b, i]) => still.has(b) && there.has(plan[i].id!)).map(([b, i]) => [b, plan[i].id!]));
    const change = changeForNew(placed, made.map((x) => ({ ...x, books: x.books.filter((b) => still.has(b)) })), h.getShelves(), all.length);
    if (isNothing(change)) return { ok: true, said: loose.length === 1 ? "I could not tell where that book belongs yet." : "I could not tell where those books belong yet." };
    const done = await this.apply(h, change, signal);
    const nameOf = new Map([...h.getShelves().map((s): [string, string] => [s.id, s.name]), ...change.create.map((s): [string, string] => [s.id, s.name])]);
    const filed = new Map(change.add.map(([b, s]) => [b, nameOf.get(s) ?? "a shelf"]));
    const names = new Set(filed.values());
    const title = (id: string) => all.find((b) => b.id === id)?.title ?? "A book";
    const said = filed.size === 1 ? `“${title([...filed.keys()][0]).slice(0, 60)}” is on ${[...names][0]}.` : `${plural(filed.size, "new book")} put on ${names.size === 1 ? [...names][0] : plural(names.size, "shelf", "shelves")}.`;
    memory.note(said, [...filed.keys()], h.uid);
    return { ok: true, said, change: done, filed };
  }
}

export const librarian = new Librarian();
