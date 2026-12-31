/**
 * What a reply shows of the tools Chat used (docs/found-in-a-book/README.md).
 *
 * Up front: a card for every note saved, and — only when an action finally
 * failed — one line in plain words. Everything else (searches, prompts,
 * books in context, a failed try that a retry fixed) waits behind a
 * "Details" tap, unchanged, for whoever wants to see the plumbing.
 */
import type { ToolEvent } from "@/lib/chatTools";
import type { FiledItemEvent } from "@/lib/workspaceSave";

/** A note Chat saved (or found already saved) this turn — drawn as a card. */
export interface SavedNoteEvent {
  entryId: string;
  title: string;
  /** "saved" a new note · "updated" added a place to one · "exists" nothing new. */
  kind: "saved" | "updated" | "exists";
  notebookId?: string | null;
  notebookName?: string | null;
  bookId?: string | null;
  bookTitle?: string | null;
  /** The file page the anchor is on (what the reader opens). */
  page?: number | null;
  /** What to call that page: the number printed on it when the book has
   *  one, else the reader's page number. */
  pageLabel?: string | null;
  quote?: string | null;
  /** When the note was entered (ISO). Absent on cards from before 2026-12-28. */
  at?: string | null;
}

/** Tools that only look things up. Their failures are Chat's business (it
 *  tries another way); the person sees them under Details. */
const QUIET_ON_FAILURE = /^(search_|read_|get_|list_|find_|lookup_|browse_|recall_|semantic_|link_memory_entries$|open_view$|check_)/;

/** Who the failed action was for, in words. */
const ACTION_WORDS: Record<string, string> = {
  create_memory_entry: "save the note",
  update_memory_entry: "change the note",
  supersede_memory_entry: "update the note",
  delete_memory_entry: "forget the note",
  save_file: "save the file",
  create_artifact: "save the document",
  create_wiki: "make the notebook",
  delete_wiki: "delete the notebook",
  rename_wiki: "rename the notebook",
  save_image_to_memory: "save the picture",
  generate_image: "make the picture",
  generate_video: "make the video",
  add_calendar_event: "add it to your calendar",
  phone: "do that on your phone",
  phone_program: "do that with a phone program",
  phone_screen: "use your phone's screen",
};

/** Summaries that are a raw error, not a sentence for a person. */
const TECHNICAL = /\bfailed:|violates|constraint|null value|duplicate key|PGRST|\b[0-9]{5}\b|relation "|column |rpc|jwt|fetch|timeout|TypeError|undefined|entry_type|knowledge_entries|_id\b/i;

export interface ToolEventView {
  /** Saved-note cards, in order. */
  saved: SavedNoteEvent[];
  /** Workspace files stored this turn that have no bubble of their own. */
  filed: FiledItemEvent[];
  /** Plain-words lines for actions that finally failed. */
  failures: string[];
  /** Everything, for the Details list (hidden events included, marked). */
  details: Array<ToolEvent & { recovered?: boolean }>;
}

export function plainFailure(ev: ToolEvent): string {
  const what = ACTION_WORDS[ev.name] || "finish that";
  const s = String(ev.summary || "").trim();
  const reason = !s || TECHNICAL.test(s) ? "" : s.replace(/\s*—\s*nothing (saved|created|changed)\.?$/i, "");
  return reason ? `Couldn't ${what}: ${reason.charAt(0).toLowerCase()}${reason.slice(1)}.`.replace(/\.\.$/, ".") : `Couldn't ${what}. Nothing was changed — try again in a moment.`;
}

export function viewToolEvents(events: readonly ToolEvent[] | undefined): ToolEventView {
  const list = (events || []).filter((e) => !e.widget);
  const saved: SavedNoteEvent[] = [];
  const filed = new Map<string, FiledItemEvent>();
  const failures: string[] = [];
  const details: Array<ToolEvent & { recovered?: boolean }> = [];
  list.forEach((ev, i) => {
    if (ev.saved) saved.push(ev.saved);
    if (ev.ok && ev.filed && ev.filed.itemKind !== "html" && ev.filed.itemKind !== "svg") filed.set(ev.filed.itemId, ev.filed);
    if (ev.ok || ev.hidden) { details.push(ev); return; }
    // A later success of the same action means a retry fixed it.
    const recovered = list.slice(i + 1).some((l) => l.ok && !l.hidden && l.name === ev.name);
    details.push(recovered ? { ...ev, recovered: true } : ev);
    if (recovered || QUIET_ON_FAILURE.test(ev.name)) return;
    const line = plainFailure(ev);
    if (!failures.includes(line)) failures.push(line);
  });
  // A save that succeeded in the end outranks every save error before it.
  return { saved: dedupeSaved(saved), filed: [...filed.values()], failures, details };
}

function dedupeSaved(saved: SavedNoteEvent[]): SavedNoteEvent[] {
  const seen = new Map<string, number>();
  const out: SavedNoteEvent[] = [];
  for (const s of saved) {
    const at = seen.get(s.entryId);
    if (at == null) { seen.set(s.entryId, out.length); out.push(s); }
    else if (s.kind !== "exists") out[at] = s; // the newer, stronger record wins
  }
  return out;
}

/** "p. 23" — the one way a page is named on a card, a note and a link. */
export function pageText(label: string | null | undefined, page: number | null | undefined): string | null {
  const l = (label || "").trim();
  if (l) return `p. ${l}`;
  return typeof page === "number" && page > 0 ? `p. ${page}` : null;
}
