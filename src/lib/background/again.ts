// Background jobs that found no free model, and when to ask again. Kept on
// the device, per account, so closing the app loses nothing: the server has
// the question and is trying it in the meantime, and the next ask finds the
// answer (background_runs in migration 20270103120000).

export type AgainJob = "chapters" | "catalog" | "tags";
export interface Again { job: AgainJob; bookId: string; since: number; tries: number; at: number }

const MINUTE = 60_000;
/** After two weeks the server has given up too. */
const GIVE_UP = 14 * 24 * 60 * MINUTE;
const keyFor = (uid: string) => `bw_background_again:${uid}`;

let uid: string | null = null;
let list: Again[] = [];
const save = () => { if (uid) try { localStorage.setItem(keyFor(uid), JSON.stringify(list)); } catch { /* this visit only */ } };

export function againFor(userId: string | null): void {
  if (uid === userId) return;
  uid = userId;
  list = [];
  if (!uid) return;
  try {
    const raw = JSON.parse(localStorage.getItem(keyFor(uid)) || "[]");
    if (Array.isArray(raw)) list = raw.filter((x) => x && typeof x.bookId === "string" && typeof x.at === "number");
  } catch { /* nothing waiting */ }
}

/** A minute behind the server's own 5, 10, 20, 40, 60: its answer is there. */
export const nextTry = (tries: number): number => Math.min(60, 5 * 2 ** Math.max(0, tries - 1)) * MINUTE + MINUTE;

export const again = {
  /** This one is waiting. */
  note(job: AgainJob, bookId: string, now = Date.now()): void {
    const had = list.find((x) => x.job === job && x.bookId === bookId);
    const tries = (had?.tries ?? 0) + 1;
    const next: Again = { job, bookId, since: had?.since ?? now, tries, at: now + nextTry(tries) };
    list = list.filter((x) => x !== had);
    if (now - next.since < GIVE_UP) list.push(next);
    save();
  },
  /** Done, or not wanted any more. */
  done(job: AgainJob, bookId: string): void {
    const left = list.filter((x) => !(x.job === job && x.bookId === bookId));
    if (left.length !== list.length) { list = left; save(); }
  },
  due: (now = Date.now()): Again[] => list.filter((x) => x.at <= now),
  all: (): readonly Again[] => list,
};
