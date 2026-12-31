// Which library someone sees. New people get their books, "read to me" and
// "ask this book". Shelves, levels, sorting and tagging wait behind one button.
// Anyone who has a shelf, or once changed the order or the view, has already
// found those tools, so they keep them.

const KEY = "cc_library_simple";
/** More books than this need sorting out. */
export const SIMPLE_UP_TO = 12;

/** "1"/"0": they chose. "auto": worked out last time, so the page does not
 *  change shape while the shelves are still loading. */
const read = () => { try { return localStorage.getItem(KEY); } catch { return null; } };
const write = (v: string) => { try { localStorage.setItem(KEY, v); } catch { /* this visit only */ } };

const usedTools = () => {
  try { return localStorage.getItem("vault_sort_by") === "name" || localStorage.getItem("vault_view_mode") === "list"; } catch { return false; }
};

export function simpleLibrary(o: { books: number; shelves: number; loading: boolean }): boolean {
  const kept = read();
  if (kept === "1" || kept === "0") return kept === "1";
  if (o.loading) return kept === "auto";
  const simple = o.shelves === 0 && !usedTools() && o.books <= SIMPLE_UP_TO;
  if (simple && kept !== "auto") write("auto");
  if (!simple && kept === "auto") write("0");
  return simple;
}
export const setSimpleLibrary = (on: boolean) => write(on ? "1" : "0");
