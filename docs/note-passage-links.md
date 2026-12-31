# Notes link back to the exact passage

2026-12-21 · branch `note-passage-links`

Ask Chat: *"Make me a list of the other toxic foods in this book, save them to
a new notebook called Toxic foods, and open it when you're done."* Chat finds
every item, makes the notebook in one call (one note per food, each anchored
to the words where the book names it) and opens it. Every row has a **p. N**
button beside it. Tap it: the reader opens the book, goes to the page that
really has those words, scrolls to them and makes them glow for a few seconds.

## What was already there

Notes already carried anchors ("locators", `docs/stage2-card-pointers.md`):
the chapter, an 8–160 char quote verified against the chapter's text, char
offsets, and an estimated page. The notebook list already showed **p. N**.
What was missing:

1. The link only opened the **page**, and the page is an estimate (derived
   from the chapter's page range), so it could be a page or two out.
2. A list meant one `create_memory_entry` call per item plus `create_wiki` and
   `open_view` — too many rounds for the 5-round reply budget.
3. A bug: PDF highlight boxes copied `DOMRect`s with `{...r}`, which copies
   nothing (the sides are prototype getters), so boxes came out unplaced — a
   dot in the page's corner. That also broke **saved reader highlights** on
   PDF pages. Fixed in `mergeLineRects`, with a test.

## How the jump works

`openPassage(app, bookId, page, quote)` (`src/lib/openPassage.ts`) now takes
the quote. It waits in `locatePassage.ts`'s pending slot for a reader that
has not mounted yet, and rides the existing `reader-go-to-page` event for
one that has.

The reader (`PdfViewer.tsx`):

- **PDF:** reads the text of the estimated page and its neighbours (±8,
  forwards first) with pdf.js `getTextContent` — no rendering — and goes to
  the first one that holds the quote. Once that page's text layer renders, it
  anchors the quote in it, draws `.locate-hl` boxes over the canvas (the same
  method as saved highlights) and scrolls the first one to the middle. The
  glow pulses twice and fades (CSS); reduced motion gets a still glow.
- **HTML books:** anchors the quote in the iframe's text and paints it with
  the CSS Custom Highlight API (`locate-passage`), then scrolls to it.
- No match nearby: it stays on the estimated page and says so in a toast.

Matching (`locateQuote`) runs on a skeleton of letters and digits only
(NFKD/NFKC-folded, lower-cased) mapped back to the source offsets. That
absorbs line-break hyphens, ligatures, curly quotes and dashes, and text-layer
spacing. If the whole quote is not there, it tries head and tail windows (48,
32, 22 chars) — for a quote that runs onto the next page, or differs in the
middle (a footnote marker, an OCR slip).

## The one-call list

`create_wiki` gained `notes` (up to 40) and `open`. Each note goes through
`create_memory_entry` itself — its permission switch, Off the record, locator
verification, duplicate folding — so nothing is bypassed. They are saved last
item first, because the notebook lists newest first: the notebook then reads
in book order. The result lists `notes_saved` and `notes_failed`. A permission
or Off-the-record refusal stops the batch. One gated prompt line (in the
Notebooks block) tells the model to find every item first, then save in one
call.

No new tool (the roster budget is unchanged) and no migration.

## Research behind it

- **W3C Web Annotation selectors** (TextQuoteSelector + TextPositionSelector)
  and **Hypothesis fuzzy anchoring** — position first, then the quote with
  context, then fuzzy: already the model for reader highlights
  (`highlights.ts`). Locators keep quote + offsets the same way.
- **Readium locators** (`text.before/highlight/after` + progression): the
  same idea for EPUB readers. The app converts EPUB to PDF, so CFIs are not
  needed.
- **CSS Custom Highlight API** — Baseline 2025 in every current browser; used
  for HTML books. On PDFs, glyphs are transparent text over a canvas, so boxes
  are drawn instead (as Hypothesis does).
- **LLM citations** (Anthropic Citations / `search_result` blocks return
  `cited_text` + char ranges): the same contract as ours. The model supplies
  the quote, the app finds the offsets — models cannot count characters.

## Checked

- Unit tests: `src/test/locatePassage.test.ts`, plus a getter-rect case in
  `highlights.test.ts`. Full suite passes (3301).
- In the reader lab (`#/arena-lab?reader`, 956×506) with a headless
  Chromium: asked for page 2 with a quote that is on page 4 → went to page 4,
  scrolled, glowed over exactly the sentence. Same with a quote spanning two
  lines with curly quotes (estimate page 5). `&html` book: scrolled to it,
  highlight registered.
- **Not yet:** a real signed-in chat making a notebook from a real model, and
  a real phone.
