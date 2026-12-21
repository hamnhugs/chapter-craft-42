// Notes are GitHub-flavoured Markdown in a plain text column — the format
// models write best, that search and Chat's context already read, and that
// survives export. This file holds the write side Chat uses: the dialect it is
// told about, exact-match edits for long notes, a guard against "rest
// unchanged" rewrites, and a light repair pass for the slips models make most
// (tables and code fences without blank lines, ragged table rows, a code
// fence left open). Researched 2026-12-21: docs/rich-notes/README.md.

/** What Chat is told it may write in a note (tool `content` description). */
export const NOTE_FORMAT_GUIDE =
  "GitHub-flavoured Markdown, shown fully formatted in the notebook on phones and desktops: # headings, **bold**, *italic*, ~~strike~~, lists, task lists (- [ ] / - [x]), " +
  "tables (| a | b | with a |---| row; a phone shows each row as a card, so keep cells short), > quotes, " +
  "callouts (> [!NOTE] / [!TIP] / [!IMPORTANT] / [!WARNING] / [!CAUTION] on the first line of a quote), fenced code with a language (```py), " +
  "math ($inline$ and $$ display $$ in LaTeX), diagrams (```mermaid flowchart / sequence / timeline / mindmap), footnotes ([^1]) and links. " +
  "No raw HTML (it shows as text) and no images from the web (they are blocked). Put a blank line before and after every table, code block and callout.";

export type NoteEdit = { old_str: string; new_str: string };

export type EditResult =
  | { ok: true; content: string; applied: number }
  | { ok: false; error: string };

function countOccurrences(hay: string, needle: string): number {
  if (!needle) return 0;
  let n = 0;
  let i = hay.indexOf(needle);
  while (i !== -1) { n++; i = hay.indexOf(needle, i + needle.length); }
  return n;
}

/**
 * Apply exact-match replacements in order, all or none. Each old_str must
 * occur exactly once in the text as it stands at that step (the same contract
 * as Anthropic's str_replace and Notion's update_content), so an edit can
 * never land in the wrong place.
 */
export function applyNoteEdits(original: string, edits: NoteEdit[]): EditResult {
  let text = original;
  for (let i = 0; i < edits.length; i++) {
    const { old_str, new_str } = edits[i] || ({} as NoteEdit);
    if (typeof old_str !== "string" || old_str.length === 0) {
      return { ok: false, error: `edits[${i}].old_str is empty — copy the exact text to change from the note.` };
    }
    if (typeof new_str !== "string") return { ok: false, error: `edits[${i}].new_str must be a string ("" deletes).` };
    let n = countOccurrences(text, old_str);
    let target = old_str;
    if (n === 0) {
      // Models often normalise line endings or trailing spaces; try that once.
      const loose = old_str.replace(/\r\n/g, "\n").replace(/[ \t]+\n/g, "\n").trim();
      if (loose && loose !== old_str) { n = countOccurrences(text, loose); target = loose; }
    }
    if (n === 0) {
      return { ok: false, error: `edits[${i}]: old_str was not found in the note. Read the note again (it may have changed) and copy the text exactly. Nothing was changed.` };
    }
    if (n > 1) {
      return { ok: false, error: `edits[${i}]: old_str matches ${n} places. Include more of the surrounding text so it matches exactly one. Nothing was changed.` };
    }
    text = text.replace(target, () => new_str);
  }
  return { ok: true, content: text, applied: edits.length };
}

const LAZY_MARKERS = [
  /\[?\(?\s*(?:the\s+)?rest\s+(?:of\s+(?:the\s+)?(?:note|content|text|table|list)\s+)?(?:is\s+|remains\s+)?unchanged/i,
  /\.\.\.\s*(?:existing|previous|original|remaining)\s+(?:content|text|rows|items|sections?)/i,
  /\[(?:same as before|unchanged|previous content|existing content)[^\]]*\]/i,
  /<!--\s*(?:unchanged|rest|existing)/i,
];

/**
 * A full rewrite of a long note that is much shorter than the original, or
 * that contains a "rest unchanged" placeholder, almost always means the model
 * elided text it meant to keep. Returns a reason to refuse, or null.
 */
export function lazyRewriteReason(before: string, after: string): string | null {
  const marker = LAZY_MARKERS.find((re) => re.test(after) && !re.test(before));
  if (marker) {
    return "The new content contains a placeholder like \"rest unchanged\" — that would delete the rest of the note. Use edits (old_str → new_str) to change just part of it, or send the whole note.";
  }
  if (before.length >= 600 && after.length < before.length * 0.5) {
    return `The new content is ${after.length} characters; the note is ${before.length}. A full rewrite that drops over half of a note is refused in case text was left out by mistake. To change one part, use edits (old_str → new_str) or append. If the user asked to cut it down, call again with allow_shrink:true.`;
  }
  return null;
}

const FENCE = /^ {0,3}(`{3,}|~{3,})/;
const TABLE_ROW = /^\s*\|.*\|\s*$/;
const TABLE_RULE = /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/;

function cellsOf(row: string): string[] {
  const inner = row.trim().replace(/^\|/, "").replace(/\|$/, "");
  // split on pipes that are not escaped
  return inner.split(/(?<!\\)\|/);
}

/**
 * Fix the slips that break rendering, without changing wording:
 * blank lines around tables, code fences and callouts; table rows padded or
 * trimmed to the header's column count; a code fence left open is closed.
 * Returns the repaired text and what was fixed, so Chat can be told.
 */
export function repairNoteMarkdown(src: string): { text: string; fixes: string[] } {
  const fixes = new Set<string>();
  const lines = String(src ?? "").replace(/\r\n?/g, "\n").split("\n");
  const out: string[] = [];
  let fence: string | null = null;
  let cols = 0; // >0 while inside a table
  const prevBlank = () => out.length === 0 || out[out.length - 1].trim() === "";

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const fm = FENCE.exec(line);
    if (fence) {
      out.push(line);
      if (fm && fm[1][0] === fence[0] && fm[1].length >= fence.length && line.trim() === fm[1]) {
        fence = null;
        if (i + 1 < lines.length && lines[i + 1].trim() !== "") { out.push(""); fixes.add("blank line after a code block"); }
      }
      continue;
    }
    if (fm) {
      if (cols) cols = 0;
      if (!prevBlank() && !/^\s*([-*+]|\d+[.)])\s/.test(out[out.length - 1]) && !/^\s*>/.test(line)) {
        out.push(""); fixes.add("blank line before a code block");
      }
      fence = fm[1];
      out.push(line);
      continue;
    }
    // table start: a row followed by a rule
    if (!cols && TABLE_ROW.test(line) && i + 1 < lines.length && TABLE_RULE.test(lines[i + 1])) {
      if (!prevBlank()) { out.push(""); fixes.add("blank line before a table"); }
      cols = cellsOf(line).length;
      out.push(line);
      const rule = lines[++i];
      const ruleCells = cellsOf(rule);
      if (ruleCells.length !== cols) {
        out.push("|" + Array.from({ length: cols }, () => "---").join("|") + "|");
        fixes.add("table divider row");
      } else out.push(rule);
      continue;
    }
    if (cols) {
      if (TABLE_ROW.test(line) || (line.includes("|") && line.trim() !== "")) {
        const cells = cellsOf(line.trim().startsWith("|") ? line : `|${line}|`);
        if (cells.length !== cols) {
          const fixed = cells.length < cols
            ? [...cells, ...Array.from({ length: cols - cells.length }, () => " ")]
            : [...cells.slice(0, cols - 1), cells.slice(cols - 1).join("\\|")];
          out.push("|" + fixed.join("|") + "|");
          fixes.add("table row with the wrong number of cells");
        } else out.push(line);
        continue;
      }
      cols = 0;
      if (line.trim() !== "") { out.push(""); fixes.add("blank line after a table"); }
    }
    // a callout opener directly under a paragraph would merge into it
    if (/^\s*>\s*\[!\w+\]/.test(line) && !prevBlank() && !/^\s*>/.test(out[out.length - 1])) {
      out.push(""); fixes.add("blank line before a callout");
    }
    out.push(line);
  }
  if (fence) { out.push(fence); fixes.add("a code block that was never closed"); }
  return { text: out.join("\n"), fixes: [...fixes] };
}

/** Headings of a note, for a short confirmation instead of echoing the body. */
export function noteOutline(md: string, max = 12): string[] {
  const heads: string[] = [];
  let inFence = false;
  for (const line of md.split("\n")) {
    if (FENCE.test(line)) { inFence = !inFence; continue; }
    if (inFence) continue;
    const m = /^(#{1,4})\s+(.+?)\s*#*\s*$/.exec(line);
    if (m) heads.push(`${"  ".repeat(m[1].length - 1)}${m[2]}`);
    if (heads.length >= max) break;
  }
  return heads;
}

/** What kinds of rich content a note holds — used to load heavy renderers only when needed. */
export function noteFeatures(md: string): { math: boolean; mermaid: boolean; code: boolean } {
  return {
    math: /\$\$[\s\S]+?\$\$|(^|[^\\$\w])\$[^\s$][^$\n]*?[^\s\\$]\$(?!\w)/.test(md),
    mermaid: /^ {0,3}(`{3,}|~{3,})\s*mermaid\b/m.test(md),
    code: /^ {0,3}(`{3,}|~{3,})/m.test(md),
  };
}

/** Upper bound on one note's text, so one runaway write can't bloat the list. */
export const NOTE_MAX_CHARS = 60_000;

// ── Undo Chat's last change to a note ──────────────────────────────────────
// Before Chat rewrites or edits a note's text, the old text is kept on this
// device (the last version per note, up to 30 notes, 14 days). The note view
// offers "Undo" while the note still reads exactly as Chat left it. No
// database column: a migration is not needed for a one-step undo.

const SNAP_KEY = "cc-note-undo";
const SNAP_MAX = 30;
const SNAP_TTL = 14 * 24 * 3600 * 1000;
export type NoteSnapshot = { before: string; after: string; at: number };

function readSnaps(): Record<string, NoteSnapshot> {
  try {
    const raw = JSON.parse(localStorage.getItem(SNAP_KEY) || "{}");
    return raw && typeof raw === "object" ? raw : {};
  } catch { return {}; }
}
function writeSnaps(all: Record<string, NoteSnapshot>) {
  const now = Date.now();
  const kept = Object.entries(all)
    .filter(([, s]) => s && now - s.at < SNAP_TTL)
    .sort((a, b) => b[1].at - a[1].at)
    .slice(0, SNAP_MAX);
  try { localStorage.setItem(SNAP_KEY, JSON.stringify(Object.fromEntries(kept))); } catch { /* full or blocked */ }
}

export function saveNoteSnapshot(id: string, before: string, after: string): void {
  if (before === after) return;
  const all = readSnaps();
  all[id] = { before, after, at: Date.now() };
  writeSnaps(all);
  try { window.dispatchEvent(new CustomEvent("note-undo-changed", { detail: id })); } catch { /* no window */ }
}

/** The undo for this note, if its text is still exactly what Chat wrote. */
export function noteSnapshotFor(id: string, current: string): NoteSnapshot | null {
  const s = readSnaps()[id];
  return s && s.after === current ? s : null;
}

export function clearNoteSnapshot(id: string): void {
  const all = readSnaps();
  if (!(id in all)) return;
  delete all[id];
  writeSnaps(all);
}

/** The note kinds the database accepts (knowledge_entries_entry_type_check).
 *  "tool" and "program" exist too but are minted by their own flows, never by
 *  a plain save. */
export const NOTE_ENTRY_TYPES = ["fact", "concept", "entity", "synthesis", "comparison", "summary"] as const;

const ENTRY_TYPE_ALIASES: Record<string, (typeof NOTE_ENTRY_TYPES)[number]> = {
  person: "entity", people: "entity", place: "entity", character: "entity", organization: "entity",
  author: "entity", book: "entity", thing: "entity",
  event: "fact", date: "fact", pointer: "fact", "document pointer": "fact", quote: "fact", note: "fact",
  list: "summary", table: "summary", catalog: "summary", overview: "summary",
  idea: "concept", theme: "concept", definition: "concept", term: "concept",
  analysis: "synthesis", insight: "synthesis", compare: "comparison", contrast: "comparison",
};

/** Map whatever kind a model names onto one the database accepts, so a save
 *  never fails on the label alone (2026-12-21: "Document Pointer" bounced a
 *  save on a real phone). Unknown kinds become "fact". */
export function normalizeEntryType(raw: unknown): string {
  const t = String(raw ?? "").trim().toLowerCase().replace(/[_-]+/g, " ");
  if (!t) return "fact";
  if ((NOTE_ENTRY_TYPES as readonly string[]).includes(t)) return t;
  if (ENTRY_TYPE_ALIASES[t]) return ENTRY_TYPE_ALIASES[t];
  for (const word of t.split(/\s+/).reverse()) {
    if ((NOTE_ENTRY_TYPES as readonly string[]).includes(word)) return word;
    if (ENTRY_TYPE_ALIASES[word]) return ENTRY_TYPE_ALIASES[word];
  }
  return "fact";
}
