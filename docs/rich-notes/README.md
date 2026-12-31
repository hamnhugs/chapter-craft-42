# Rich notes + pick-and-forget

2026-12-21. Chat can save tables, checklists, callouts, code, math and diagrams into a notebook,
and the notebook shows them properly on a phone, a half-screen tile and a desktop. Notes can be
picked with a press and hold and forgotten one or many at a time.

Research: `~/Work/reports/AI rich notes in notebooks.md` (notes in
`~/Work/research_notes/AI rich notes in notebooks/`).

## What was wrong

- The note view used bare `react-markdown`: no GFM, so a table Chat saved showed as `| a | b |`.
- `prose` classes emit **no CSS** in this app (`@tailwindcss/typography` is installed, never
  registered), so notes had no heading sizes, no bullets, no spacing: one wall of text.
- Chat could only replace a whole note, so changing one row of a long note meant resending all of it,
  and a lazy "rest unchanged" rewrite would have deleted the rest.

## What it does now

**Format.** Notes stay GitHub-flavoured Markdown in the same `content` text column (no migration).
That's the format models write best, it's what search and Chat's context already read, and it
survives export. Notion's agent API (2026-12) and Tiptap's AI bridge chose the same.

| Writes | Shows as |
| --- | --- |
| `\| a \| b \|` tables | a table when wide; one card per row under 34rem (reuses `TableBox`) |
| `- [ ]` / `- [x]` | real checkboxes; **ticking one saves the note** |
| `> [!NOTE]` … `[!CAUTION]` (+ Obsidian names) | a labelled callout box |
| ```` ```py ```` | code with a header row (language, Wrap, Copy, outside the scroller) and theme-matched colours |
| `$x$`, `$$…$$` | KaTeX; "costs $5 and $10" stays text (Pandoc rule) |
| ```` ```mermaid ```` | a diagram that fits the width; Expand opens a zoomable full screen view |
| `[^1]` | footnotes; the link scrolls within the note (a bare `#` would change the hash route) |

**Renderer:** `src/components/rich/RichMarkdown.tsx`, used by the note view and the editor's
Preview tab. The whole note is one size container (`.cc-rich`), so everything fits the space the
note has, not the screen. Typography and colours come from the theme tokens (`index.css`,
"Rich notes"), so light and dark themes both read right.

**Chat's tools** (`chatTools.ts`, helpers in `src/lib/noteMarkdown.ts`):
- `create_memory_entry` / `update_memory_entry` describe the dialect in the `content` field
  (`NOTE_FORMAT_GUIDE`): the tool description is where models look.
- `update_memory_entry` gained `edits` (exact `old_str → new_str`, each must match once,
  all or none: the str_replace contract), `append`, and `allow_shrink`.
- A full `content` rewrite that drops over half of a 600+ char note, or contains a
  "rest unchanged" placeholder, is refused with advice to use `edits`.
- Every write is repaired first (blank lines round tables/fences/callouts, ragged table rows,
  an unclosed fence) and the result reports `format_fixed`, `chars` and the note's `outline`
  rather than echoing the body. Notes cap at 60,000 chars.

**Chat replies** use the same renderer (`ChatMarkdown`, compact, sized to the bubble). A
reply still streaming in never draws half a diagram or formula: `rehypeOpenFences` marks a
```` ``` ```` / `$$` block whose closing fence has not arrived, and it shows as source until it
closes ("drawing when the reply finishes").

**Undo Chat's change:** before `update_memory_entry` changes a note's text, the old text is kept
on this device (last version per note, 30 notes, 14 days; `saveNoteSnapshot`). The note shows
"Chat changed this note · Undo" while it still reads exactly as Chat left it. No migration;
it does not follow you to another device.

**Code colours:** Shiki 4.6.1 core + JavaScript regex engine (no WASM), one grammar per
language loaded on first use (python, js/ts/tsx/jsx, json, bash, sql, html, css, yaml,
markdown). Its CSS-variables theme maps to each app theme (`.cc-code` in index.css). Tokens
render as React text; no highlighter HTML reaches the page. Not used mid-stream or over 20k chars.

**Editor:** stays a textarea, now with Write / Preview tabs. The research tested Tiptap, Milkdown,
Lexical and BlockNote: every one rewrote GFM on save (Tiptap escaped the callouts and footnotes),
and all have open Android keyboard bugs. Next step if wanted: CodeMirror 6 live preview.

**Pick and forget:** press and hold a note (450 ms, cancelled by scrolling; right-click on a
desktop) to pick it. Then tap to pick more, use All/None, and Forget. One confirmation names the
count, and one request deletes them all (`deleteKnowledgeEntries`). Esc or ✕ stops picking.
Picking clears on a new notebook, screen or tab. Hook: `src/lib/useLongPress.ts`.

**List lines:** `fallbackHook` reads past tables, code, diagrams, callout markers and task boxes,
so a rich note's preview line is words, not syntax.

## Security (model text is untrusted)

- No `rehype-raw`: HTML in a note shows as text.
- `safeUrlTransform` still blocks images from the web (prompt-injection exfiltration).
- KaTeX **0.19.1** pinned, `trust:false`, `maxSize`/`maxExpand` capped. `rehype-katex` is not used:
  it depends on `katex ^0.16`, inside CVE ranges fixed in 0.18.2.
- Mermaid **12.4.1** pinned (13.0.0 was five days old), `securityLevel:"strict"`,
  `htmlLabels:false`, source capped at 8,000 chars, errors caught: a bad diagram shows its source.
- KaTeX and Mermaid are lazy chunks: they load only when a note has math or a diagram.

## Try it

`#/arena-lab?richchat` (`&tab=Chat` on a phone) shows rich Chat replies, one still streaming.

`#/arena-lab?richnotes` opens the Meditations notebook with sample notes (in memory, no sign-in):
a table, callouts, a checklist, footnotes, math, code, a diagram, a broken diagram, and blocked
HTML and images. Press and hold a note to pick it.

`PORT=5199 node docs/rich-notes/shoot.mjs` (with `vite --port 5199` running) shoots 360 / 476 /
956 / 1280 widths in Bookworm and Scriptorium-day, and checks: no sideways page scroll, nothing
sticking out of the note, ticking saves, Undo restores Chat's edit, hold → tap → Forget deletes
two notes, and Chat shows callouts, a drawn diagram, math, coloured code and a waiting diagram for
the streaming reply. Results from 2026-12-21: all passed, no console errors (`shots/checks.json`,
sample shots in `shots/`).

Tests: `src/test/noteMarkdown.test.ts`.

## Not done / not checked

- Never run signed in against the real database, and never with a real model writing notes.
- Never on a real phone: the hold timing and haptics are from emulated touch only.
- Undo lives on the device that ran the chat; `supersede_memory_entry` is still the
  cross-device, history-keeping path.
- Shiki 4.7.0 came out the day this was built; 4.6.1 is pinned until it settles.
