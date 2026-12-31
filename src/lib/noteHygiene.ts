/**
 * Notes are for people: plain titles, no database ids, no internal field
 * names. Chat (or a saved prompt) sometimes writes notes like a record —
 * "Document Pointer: …", "Book ID: 8d4e18a1-…", "Anchored Locator: …".
 * These helpers clean that up when a note is saved and when an older note is
 * shown. The book and page a note points at are shown by the app from the
 * note's anchor, so nothing a reader needs is lost.
 */

const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi;

/** Field labels that only mean something to the database. Lines that are
 *  nothing but one of these (plus a value) are dropped. */
const INTERNAL_LINE = /^\s*(?:[-*+]\s+|\d+[.)]\s+)?(?:\*\*|__)?\s*(?:book|chapter|entry|note|wiki|notebook|neuron|card|source|document)[ _-]?(?:id|identifier|uuid|identification number)\s*(?:\*\*|__)?\s*[:：]/i;
const LOCATOR_LINE = /^\s*(?:[-*+]\s+|\d+[.)]\s+)?(?:\*\*|__)?\s*(?:anchored\s+)?locators?\s*(?:\*\*|__)?\s*[:：]/i;

/** Labels renamed to plain words. */
const RENAME: Array<[RegExp, string]> = [
  [/\b(?:book|source)\s+identification\b/gi, "Book"],
  [/\bdocument\s+pointer\b/gi, "Note"],
];

/** "Document Pointer: X", "Pointer: X", "Pointer2 – X", "Source pointer: X" → "X". */
const TITLE_PREFIX = /^\s*(?:(?:document|source|book|memory)\s+)?(?:pointer\d*|locator|memory|note|entry|card|neuron)\s*[:\-–—|]\s*/i;

export function cleanNoteTitle(raw: string): string {
  let t = String(raw || "").replace(UUID, "").replace(/\s{2,}/g, " ").trim();
  for (let i = 0; i < 2; i++) t = t.replace(TITLE_PREFIX, "");
  t = t.replace(/\(\s*\)/g, "").replace(/\s{2,}/g, " ").trim();
  // "High-Oxalate Superfoods Catalog (Toxic Superfoods)" stays readable as is;
  // only an empty result falls back to the original.
  return t || String(raw || "").trim();
}

export function cleanNoteBody(raw: string): string {
  const src = String(raw || "");
  if (!src) return src;
  const out: string[] = [];
  let inFence = false;
  for (const line of src.split("\n")) {
    if (/^\s*(```|~~~)/.test(line)) { inFence = !inFence; out.push(line); continue; }
    if (inFence) { out.push(line); continue; }
    if (INTERNAL_LINE.test(line) || LOCATOR_LINE.test(line)) continue;
    let l = line
      // "(Book identification number: 8d4e…)" / "(ID: 8d4e…)" → gone
      .replace(/\s*\((?:[^()]{0,40}\b(?:id|identifier|identification number|uuid)\b[^()]{0,4}[:：]?\s*)?[0-9a-f]{8}-[0-9a-f-]{27}\)/gi, "")
      .replace(UUID, "");
    for (const [re, to] of RENAME) l = l.replace(re, to);
    // A line left with only its label after the id came out ("- **Book:** ").
    if (/^\s*(?:[-*+]\s+)?(?:\*\*|__)?[^:*_]{1,40}(?:\*\*|__)?\s*[:：]\s*(?:\*\*|__)?\s*$/.test(l) && /[0-9a-f]{8}-/i.test(line)) continue;
    out.push(l.replace(/[ \t]+$/, ""));
  }
  return out.join("\n").replace(/\n{3,}/g, "\n\n").trim();
}

/** True when the text still carries something only a database would say. */
export function looksTechnical(text: string): boolean {
  UUID.lastIndex = 0;
  return UUID.test(String(text || "")) || /\b(book|chapter)[ _-]?id\b|anchored locator/i.test(String(text || ""));
}
