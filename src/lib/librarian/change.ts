import { supabase } from "@/integrations/supabase/client";
import type { BookFolder } from "@/lib/bookFolders";
import type { BookDocument } from "@/types/library";
import { fewestOn, type Sorted } from "./sort";

// What the librarian is about to do to the shelves, doing it, and taking it
// back. A change is a list of differences, never "set everything to this", so
// undoing it leaves alone whatever the reader did in the meantime.

/** The librarian's shelves are numbered from here; the reader's own start at 0
 *  and stand first. It is also how another device knows it has been here. */
export const LIBRARIAN_FROM = 1000;
/** Put back after an undo: "the librarian was asked to leave these alone". */
export const HANDS_OFF = -1;

type Pair = [bookId: string, shelfId: string];
export interface Change {
  create: { id: string; name: string; index: number }[];
  /** Renamed or moved along, with what it was. */
  set: { id: string; name: string; index: number; was: { name: string; index: number } }[];
  retire: { id: string; /** Where books in the Trash that stood on it go. */ heir: string | null }[];
  add: Pair[];
  remove: Pair[];
}
/** A change that has been made, with what it takes to undo it. */
export interface Done extends Change { rows: Record<string, unknown>[] }

export const isNothing = (c: Change) => !c.create.length && !c.set.length && !c.retire.length && !c.add.length && !c.remove.length;

/**
 * Turn a sorted library into differences.
 * `own`: shelves the reader made, named or filled by hand. `hands`: books they
 * moved themselves. Neither is ever taken apart.
 */
export function changeFrom(sorted: Sorted, books: BookDocument[], shelves: BookFolder[], own: ReadonlySet<string>, hands: ReadonlySet<string>, newId: () => string = () => crypto.randomUUID()): Change {
  const c: Change = { create: [], set: [], retire: [], add: [], remove: [] };
  const safe = new Set([...own, ...sorted.personal]);
  const alive = new Map(shelves.map((s) => [s.id, s]));
  // A shelf that was there when this was thought out and is gone now was
  // deleted by the reader. It does not come back.
  const ids = sorted.shelves.map((s) => (s.id ? (alive.has(s.id) ? s.id : null) : newId()));
  sorted.shelves.forEach((s, i) => {
    const id = ids[i];
    if (!id) return;
    const old = alive.get(id);
    if (!old) { c.create.push({ id, name: s.name, index: LIBRARIAN_FROM + i }); return; }
    if (safe.has(old.id)) return;
    if (old.name !== s.name || old.sort_index !== LIBRARIAN_FROM + i) c.set.push({ id: old.id, name: s.name, index: LIBRARIAN_FROM + i, was: { name: old.name, index: old.sort_index } });
  });
  const stays = new Set([...ids, ...safe]);
  const gone = shelves.filter((s) => !stays.has(s.id));
  const goneIds = new Set(gone.map((s) => s.id));
  const went = new Map<string, Map<string, number>>();
  for (const b of books) {
    const k = sorted.home.get(b.id);
    const to = k === undefined ? null : ids[k];
    if (to && !hands.has(b.id) && !b.folderIds.includes(to)) c.add.push([b.id, to]);
    for (const s of b.folderIds) {
      if (s === to || safe.has(s) || !alive.has(s)) continue;
      // A hand-placed book keeps its place; its shelf is `own`, so it stays too.
      // A book nobody could place keeps the shelf it has, if that one stays.
      if (goneIds.has(s) || (to && !hands.has(b.id))) c.remove.push([b.id, s]);
      if (to && goneIds.has(s)) { const m = went.get(s) ?? new Map<string, number>(); m.set(to, (m.get(to) ?? 0) + 1); went.set(s, m); }
    }
  }
  for (const s of gone) c.retire.push({ id: s.id, heir: [...(went.get(s.id) ?? [])].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null });
  return c;
}

/** New books onto shelves that stand, plus any shelf their number now calls for. */
export function changeForNew(placed: Map<string, string>, made: { name: string; books: string[] }[], shelves: BookFolder[], total: number, newId: () => string = () => crypto.randomUUID()): Change {
  const c: Change = { create: [], set: [], retire: [], add: [...placed], remove: [] };
  let index = Math.max(LIBRARIAN_FROM - 1, ...shelves.map((s) => s.sort_index));
  for (const m of made) {
    if (m.books.length < Math.max(3, fewestOn(total))) continue;
    const id = newId();
    c.create.push({ id, name: m.name, index: ++index });
    c.add.push(...m.books.map((b): Pair => [b, id]));
  }
  return c;
}

const table = (name: string) => supabase.from(name as never) as any; // eslint-disable-line @typescript-eslint/no-explicit-any
const must = <T,>(r: { data: T; error: unknown }): T => { if (r.error) throw r.error; return r.data; };
const chunks = <T,>(a: T[], n: number): T[][] => Array.from({ length: Math.ceil(a.length / n) }, (_, i) => a.slice(i * n, i * n + n));

async function link(uid: string, pairs: Pair[]) {
  for (const part of chunks(pairs, 400)) {
    must(await table("book_shelf_members").upsert(part.map(([book_id, folder_id]) => ({ book_id, folder_id, user_id: uid })), { onConflict: "folder_id,book_id", ignoreDuplicates: true }));
  }
}
async function unlink(uid: string, pairs: Pair[]) {
  const by = new Map<string, string[]>();
  for (const [b, s] of pairs) by.set(s, [...(by.get(s) ?? []), b]);
  for (const [s, ids] of by) for (const part of chunks(ids, 100)) {
    must(await table("book_shelf_members").delete().eq("user_id", uid).eq("folder_id", s).in("book_id", part));
  }
}
/** `was`: only if that is still its name. */
const nameShelf = async (id: string, name: string, sort_index: number, was?: string) => {
  const q = table("book_folders").update({ name, sort_index }).eq("id", id);
  return must(await (was === undefined ? q : q.eq("name", was)).select("id"));
};
/** Which of these books have not been deleted for good. */
async function living(uid: string, ids: string[]): Promise<Set<string>> {
  const out = new Set<string>();
  for (const part of chunks([...new Set(ids)], 100)) for (const r of must<{ id: string }[]>(await table("books").select("id").eq("user_id", uid).in("id", part)) ?? []) out.add(r.id);
  return out;
}

/** Everything standing on these shelves, books in the Trash included. */
async function standing(uid: string, shelves: string[]): Promise<Pair[]> {
  const out: Pair[] = [];
  for (const ids of chunks(shelves, 50)) for (let from = 0; ; from += 500) {
    const rows = must<{ book_id: string; folder_id: string }[]>(await table("book_shelf_members").select("book_id, folder_id").eq("user_id", uid).in("folder_id", ids).order("book_id").order("folder_id").range(from, from + 499)) ?? [];
    out.push(...rows.map((r): Pair => [r.book_id, r.folder_id]));
    if (rows.length < 500) break;
  }
  return out;
}

/** The library moved under the librarian (another device, another tab). */
export class ShelvesChanged extends Error { constructor() { super("The shelves changed while I was sorting, so I left them alone."); } }
/** It failed in the middle, and so did putting things back. */
export class HalfDone extends Error { constructor() { super("The connection dropped half-way. Open Librarian and press “Put the shelves back”."); } }

/**
 * Make the change. Adding comes before taking away, and a shelf goes last, so
 * stopping half-way leaves books on too many shelves and never on none. What
 * fails is taken back.
 * `before` is given the way back just before the first write: if the app is
 * closed in the middle, that is what puts things right.
 * `before` gets the way back just before the first write: if the app is closed
 * in the middle, that is what puts things right.
 */
export async function make(uid: string, c: Change, expected: readonly string[], before: (d: Done) => void = () => {}): Promise<Done> {
  const rows = must<Record<string, unknown>[]>(await table("book_folders").select("*").eq("user_id", uid)) ?? [];
  const ids = new Set(rows.map((r) => r.id as string));
  if (ids.size !== expected.length || expected.some((id) => !ids.has(id))) throw new ShelvesChanged();
  const gone = new Set(c.retire.map((r) => r.id));
  const heirs = c.retire.flatMap((r) => (r.heir ? [r.heir] : []));
  const now = await standing(uid, [...new Set([...gone, ...heirs, ...c.add.map(([, s]) => s)])].filter((id) => ids.has(id)));
  const there = new Set(now.map(([b, s]) => `${b} ${s}`));
  const had = now.filter(([, s]) => gone.has(s));
  const known = new Set(c.remove.map(([b, s]) => `${b} ${s}`));
  const heir = new Map(c.retire.map((r) => [r.id, r.heir]));
  const unseen = had.filter(([b, s]) => !known.has(`${b} ${s}`));
  const add = [...c.add, ...unseen.flatMap(([b, s]): Pair[] => { const h = heir.get(s); return h ? [[b, h]] : []; })];
  const alive = await living(uid, add.map(([b]) => b));
  const done: Done = {
    ...c,
    // Only what is really new: undoing must not take a book off a shelf it was on before.
    add: add.filter(([b, s]) => alive.has(b) && !there.has(`${b} ${s}`)),
    remove: [...c.remove, ...unseen],
    rows: rows.filter((r) => gone.has(r.id as string)),
  };
  before(done);
  try {
    if (c.create.length) must(await table("book_folders").insert(c.create.map((s) => ({ id: s.id, user_id: uid, name: s.name, sort_index: s.index }))));
    await link(uid, done.add);
    for (const s of c.set) await nameShelf(s.id, s.name, s.index, s.was.name);
    await unlink(uid, done.remove.filter(([, s]) => !gone.has(s)));
    for (const part of chunks([...gone], 50)) must(await table("book_folders").delete().eq("user_id", uid).in("id", part));
  } catch (e) {
    try { await takeBack(uid, done, false); } catch (err) { console.error("Could not take the change back:", err); throw new HalfDone(); }
    throw e;
  }
  return done;
}

/** Undo. Shelves come back as themselves (same id, same summary); what the
 *  reader has changed since stays changed. */
export async function takeBack(uid: string, d: Done, handsOff = true): Promise<void> {
  const now = new Map((must<{ id: string; name: string }[]>(await table("book_folders").select("id, name").eq("user_id", uid)) ?? []).map((r) => [r.id, r.name]));
  const mark = (i: number) => (handsOff && i === 0 ? HANDS_OFF : i);
  const back = d.rows.filter((r) => !now.has(r.id as string));
  if (back.length) must(await table("book_folders").insert(back.map((r) => ({ ...r, sort_index: mark(Number(r.sort_index) || 0) }))));
  for (const s of d.set) if (now.has(s.id)) await nameShelf(s.id, now.get(s.id) === s.name ? s.was.name : now.get(s.id)!, mark(s.was.index));
  // A book deleted for good since then cannot be put back anywhere.
  const books = await living(uid, d.remove.map(([b]) => b));
  const there = new Set([...now.keys(), ...back.map((r) => r.id as string)]);
  await link(uid, d.remove.filter(([b, s]) => books.has(b) && there.has(s)));
  await unlink(uid, d.add.filter(([, s]) => now.has(s)));
  // A shelf the librarian made goes, unless the reader has put something on
  // it or given it a name.
  const made = d.create.filter((s) => now.get(s.id) === s.name).map((s) => s.id);
  const inUse = new Set((made.length ? await standing(uid, made) : []).map(([, s]) => s));
  const empty = made.filter((id) => !inUse.has(id));
  if (empty.length) must(await table("book_folders").delete().eq("user_id", uid).in("id", empty));
}
