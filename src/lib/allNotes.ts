/** Every note across every notebook, newest first, a page at a time. */
import { supabase } from "@/integrations/supabase/client";
import { parseLocators, type CardLocator } from "@/lib/cardLocators";
import { cleanNoteBody, cleanNoteTitle } from "@/lib/noteHygiene";
import { MOMENT_TAG } from "@/lib/moments";
import { fallbackHook } from "@/lib/notesIndex";

export const NOTES_PAGE = 40;

export interface ListedNote {
  id: string;
  title: string;
  /** One or two lines of what it says: for a moment, the answer. */
  says: string;
  moment: boolean;
  wikiId: string | null;
  bookId: string | null;
  place: CardLocator | null;
  at: string;
}

export type NoteKind = "all" | "moments";

/** A moment's text opens with the question, which is already its title. */
export function answerOf(content: string): string {
  const body = cleanNoteBody(content);
  return body.startsWith("> **You asked**") ? body.replace(/^(?:>.*(?:\n|$))+/, "").trim() : body;
}

export function listedNote(r: Record<string, unknown>): ListedNote {
  const place = parseLocators(r.locators)[0] ?? null;
  const tags = Array.isArray(r.tags) ? r.tags : [];
  return {
    id: String(r.id), title: cleanNoteTitle(String(r.title || "")) || "Untitled",
    says: fallbackHook(answerOf(String(r.content || "")).slice(0, 1200), 220) || String(r.hook || ""),
    moment: tags.includes(MOMENT_TAG), wikiId: (r.wiki_id as string) ?? null,
    bookId: place?.book_id ?? (r.source_book_id as string) ?? null, place, at: String(r.created_at || ""),
  };
}

export async function fetchNotes(kind: NoteKind, from: number, bookId?: string | null): Promise<ListedNote[]> {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- columns from migrations the generated types lag behind
  let q: any = supabase.from("knowledge_entries")
    .select("id, title, content, hook, tags, locators, wiki_id, source_book_id, created_at" as "*")
    .is("superseded_by" as "id", null).eq("archived" as "id", false as never)
    .not("entry_type", "in", "(tool,program)");
  if (kind === "moments") q = q.contains("tags", [MOMENT_TAG]);
  if (bookId && /^[0-9a-f-]{36}$/i.test(bookId)) q = q.or(`source_book_id.eq.${bookId},locators->0->>book_id.eq.${bookId}`);
  const { data, error } = await q.order("created_at", { ascending: false }).order("id", { ascending: true }).range(from, from + NOTES_PAGE - 1);
  if (error) throw error;
  return ((data || []) as Record<string, unknown>[]).map(listedNote);
}
