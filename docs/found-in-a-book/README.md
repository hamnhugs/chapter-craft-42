# Found in a book: ask → save → open

2026-12-21 · branch `found-in-a-book` (on top of PR #54)

The loop shown in the "Found in a book" video ads: ask Chat about a book,
say "save that", tap the card, tap **Open page 23**, land on the words. Each
step is on screen for about 3 seconds, muted, on a phone, so each one has to
read at a glance.

Reference recording (real phone, 2026-12-21):
`~/Downloads/az_recorder_20261221_115132_edited.mp4`. What it showed, and
what changed:

| # | Before | Now |
|---|---|---|
| 1 | Save step showed tool chips ("Searched 6 chapter(s)…", "Created memory 'Pointer: …' anchored to 1 passage(s)", "Prompt: Pointer2 · default", "2 books in context") | One card: **Saved to Life Extension** · note title · book · **p. 23**, tap opens the note. Everything else sits under a small **Details** tap, unchanged |
| 2 | A plain question saved a note | `create_memory_entry` refuses unless the message asks to save (or says yes to Chat's offer). The refusal is hidden from the person |
| 3 | Title "Document Pointer: …", body with "Book ID: 8d4e18a1-…", "Anchored Locator" | Titles lose "Pointer:"-style prefixes; bodies lose ids and internal field lines, on save and when older notes are shown |
| 4 | Link said page 27, note body said 32–35 | One page everywhere: the page the words are really on (23 for Table 3.1) |
| 5 | Landed on a small white page with a faint grey glow | Zooms to reading size on a phone, yellow highlighter sweeps in and stays, "Found on p. 23" pill |
| 6 | Red box for a failed try that a retry fixed | Shown only under Details, marked "retried". A final failure is one plain sentence |

## Where "Pointer2" came from

It is a saved prompt in the account (`prompt_presets`, name `Pointer2`,
created 2026-08-25, active, scope both). Its first rule asks for a
"structured Document Pointer (Book ID, Chapter Name, Page Range, …)" to be
saved "automatically … without asking for manual user confirmation". That
caused issues 2 and 3. It is the user's data and was **not** edited. The
app-side rules now win anyway (saves need an ask; ids and field names are
cleaned), but the prompt still tells Chat to write that way, so it's worth
turning it off or rewriting it in Settings → Prompts.

## The page numbers (issue 4)

Checked on the real book (`Toxic Superfoods`, 534-page PDF):

- The PDF has **no page labels** and **no printed page numbers** on its
  pages. It is an ebook converted to PDF.
- Table 3.1 is on **file page 23**, the page the reader showed. Chapter 3
  starts there.
- The note's "27" was `approxPage`: a straight-line guess across the
  chapter's page range. This book's "Introduction" covers pages 8–192, so
  the guess was 4 pages off.
- The "32–35" came from the model reading numbers inside the book's text,
  most likely its index ("spinach, 35, 37, 40, 52, 194, 216" on file page
  328). Those are print-edition page numbers. This file doesn't have that
  edition's pages.

So the printed paper-book number can't be shown for this copy, because it
isn't in the file. What's shown now (`src/lib/bookPages.ts`):

1. When a note is saved, each anchor's words are looked up in the PDF's own
   page text (pdf.js `getTextContent`, no rendering, ~40 ms for this book),
   nearest the estimate first, within the chapter, then outwards. The
   anchor stores the real `page` and `page_checked: true`.
2. The page is **named**:
   - by the PDF's page label, when the file has useful labels;
   - else by a printed page number (folio): a number alone on its line in
     the top or bottom 9% of the page, trusted only when a neighbouring
     page's number agrees (+1 per page). Chapter numbers and table values
     in the margin don't pass;
   - else by the reader's page number.
   When the name differs from the file page it is stored as `page_label`,
   and the reader's page box shows it ("p. 32").
3. `search_book_text` checks the top hits' pages the same way, so the
   answer Chat writes cites the same page the note will open. The prompt
   and the search result both say not to cite numbers from the book's own
   index, contents or "see page N".
4. The save result tells Chat the note's pages (`pages: ["p. 23"]`), and
   the card, the note's **Open page** button and the reader all read
   `page_label ?? page`.
5. Older notes (saved before this, no `page_checked`) look their page up
   when opened. The link shows "Open the page" until it knows, and never
   shows a number it then changes. After 3 s it falls back to the estimate.

The body of an older note may still say "pages 32 to 35", because the model
wrote it. New notes are told not to put page numbers in the body.

## The open step (issue 5)

`PdfViewer.tsx`:

- **Reading size, this visit only.** On a narrow screen (< 640 px) the page
  zooms so body type is ~14–17 CSS px. The size comes from the page's own
  glyph heights. It crops to the text column when whole lines still fit,
  else it starts the view at the first highlighted word. The saved zoom
  setting isn't touched. Turning the page, pinching or a zoom button ends
  it.
- **Highlighter.** Yellow boxes over the canvas, drawn left to right line
  by line (420 ms each, 110 ms stagger) with one soft ring pulse. They stay
  until the page turns. Reduced motion: no animation.
- **"Found on p. 23"** pill pops in at the top for 2.8 s.
- Re-painted after every text-layer render, so the marks stay put through
  the zoom change. Scrolled to the middle while the jump is fresh (2.5 s).
- Bug fixed on the way: the highlight layers have `z-index`, which makes
  them their own group, so `mix-blend-mode: multiply` on the boxes only
  blended inside the layer and the colour **covered** the ink. That's why
  the old glow looked grey. The layer itself now blends with the page,
  for both the passage highlight and saved reader highlights.

## Errors (issue 6)

`src/lib/toolEventView.ts` decides what a reply shows:

- `saved` events become cards. Several in one reply (a `create_wiki` list)
  become one card: "Saved 5 notes to …", tap opens the notebook.
- A failure followed by a success of the same tool is **recovered**: it
  shows under Details only.
- Lookups (`search_*`, `read_*`, `get_*`, `list_*`, `link_memory_entries`,
  …) fail quietly. Chat tries another way, and they show under Details.
- Any other final failure is one plain line ("Couldn't save the note.
  Nothing was changed — try again in a moment."). Raw database errors are
  never shown up front.
- `hidden` events (the refused save) appear only under Details.

## Save intent (issue 2)

`src/lib/saveIntent.ts` `askedToSave(message, previousReply)`: save /
remember / note it down / add to my notebook / bookmark…, not when negated
("don't save"), and a bare "yes" counts only when Chat's last reply offered
to save. `ChatContext` passes it as `saveRequested`. Programs and labs don't
pass it, so they aren't gated.

**Changed 2026-12-25:** a standing instruction to save automatically (a saved
prompt, or said earlier in the chat) now counts as asking. See
[autosave-no-repeat.md](../autosave-no-repeat.md).

## Checked

- `src/test/foundInABook.test.tsx` (20 tests): the recording's exact
  messages, the quiet refusal (no database write), the plain title and body
  on save, the page checked in the book and the same "p. 23" in the tool
  result, the card and the note link (and "p. 32" for a printed page),
  fallback when the book can't be checked, the card's tap targets, retry and
  failure display, page lookup / folio detection / labels, note clean-up.
- `src/test/promptToolTruth.test.ts` baseline re-captured (+352 chars).
- The real book through `findQuotePage`: page 23 in 43 ms, and no false
  printed numbers on pages 1–120.
- Lab `#/arena-lab?reader&found` with `docs/found-in-a-book/shoot.mjs`
  (headless Chromium, 360×780 phone, 476×506 tile, 956×506): 27/27 checks.
  Answer with no plumbing up front, card text, no red box for the retried
  save, Details keeps the steps, card → note, note has no ids, note → reader
  lit on p. 3 with the first words in view, text ~14.5 px on a phone, pill
  then highlight stays.
- Not yet checked: signed in with a real model on a real phone.
