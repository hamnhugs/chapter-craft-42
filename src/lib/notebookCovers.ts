/**
 * Which books a notebook is about: the ones its notes point at, most notes
 * first. A notebook wears their covers in the list, so "the sleep one" is
 * found by the book you know rather than by a coloured dot.
 */
import { supabase } from "@/integrations/supabase/client";
import { fetchAllPages } from "@/lib/knowledgeApi";
import type { BookDocument } from "@/types/library";

export interface NoteSource { wiki_id: string | null; source_book_id?: string | null; book_id?: string | null; chapter_id?: string | null }

/** Covers a notebook shows at most. */
export const COVERS_SHOWN = 3;

/** Notebook id → its books, most notes first (name order breaks a tie, so
 *  the covers don't swap places between visits). */
export function booksByNotebook(rows: readonly NoteSource[], books: readonly BookDocument[]): Map<string, BookDocument[]> {
  const byId = new Map(books.map((b) => [b.id, b]));
  const byChapter = new Map<string, BookDocument>();
  for (const b of books) for (const c of b.chapters) byChapter.set(c.id, b);
  const counts = new Map<string, Map<BookDocument, number>>();
  for (const r of rows) {
    if (!r.wiki_id) continue;
    const b = byId.get(r.book_id || "") ?? byChapter.get(r.chapter_id || "") ?? byId.get(r.source_book_id || "");
    if (!b) continue;
    const n = counts.get(r.wiki_id) ?? new Map<BookDocument, number>();
    n.set(b, (n.get(b) ?? 0) + 1);
    counts.set(r.wiki_id, n);
  }
  return new Map([...counts].map(([id, n]) => [id, [...n].sort((x, y) => y[1] - x[1] || x[0].title.localeCompare(y[0].title)).map(([b]) => b)]));
}

let cache: NoteSource[] | null = null;
if (typeof window !== "undefined") {
  try { window.addEventListener("knowledge-entries-changed", () => { cache = null; }); } catch { /* non-browser */ }
}
export function forgetNoteSources(): void { cache = null; }

/** Where every note came from: four short ids a note, never its text. */
export async function fetchNoteSources(): Promise<NoteSource[]> {
  if (cache) return cache;
  const rows = await fetchAllPages<NoteSource>(() => supabase
    .from("knowledge_entries")
    .select("wiki_id, source_book_id, book_id:locators->0->>book_id, chapter_id:locators->0->>chapter_id" as "*")
    .is("superseded_by" as "id", null)
    .eq("archived" as "id", false as never)
    .order("id", { ascending: true }));
  cache = rows;
  return rows;
}
