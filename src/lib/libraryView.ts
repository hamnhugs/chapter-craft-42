// Three ways to look at the same books. Every one of them shows the switch
// (LibraryViewSwitch), so there is always a way to the others: the old
// "simple library" hid it and could not be left.

export type LibraryView = "shelves" | "covers" | "list";
export const LIBRARY_VIEWS: { id: LibraryView; label: string; says: string }[] = [
  { id: "shelves", label: "Shelves", says: "Your books on their shelves" },
  { id: "covers", label: "Covers", says: "Every book, face out" },
  { id: "list", label: "List", says: "Every book with its details" },
];

const KEY = "cc_library_view";
/** What was worked out last time, so the page keeps its shape while loading. */
const LAST = "cc_library_view_last";
/** For when the browser keeps nothing: the switch must still work. */
const held = new Map<string, string>();
const get = (k: string) => { try { return localStorage.getItem(k) ?? held.get(k) ?? null; } catch { return held.get(k) ?? null; } };
const put = (k: string, v: string) => { try { localStorage.setItem(k, v); held.delete(k); } catch { held.set(k, v); } };
const isView = (v: string | null): v is LibraryView => LIBRARY_VIEWS.some((x) => x.id === v);

/** The view someone chose, or the one that suits what they have. */
export function libraryView(o: { shelves: number; loading: boolean }): LibraryView {
  const chosen = get(KEY);
  if (isView(chosen)) return chosen;
  if (get("vault_view_mode") === "list") return "list"; // chosen before this switch existed
  const last = get(LAST);
  if (o.loading) return isView(last) ? last : "shelves";
  // Without shelves a row of bookcases has nothing to say.
  const view = o.shelves > 0 ? "shelves" : "covers";
  if (view !== last) put(LAST, view);
  return view;
}
export const chooseLibraryView = (v: LibraryView) => put(KEY, v);
