# Page mentions open the book there

2026-12-21 · branch `page-links`

Ask Chat for the toxic foods in a dog-care book. It lists them: *Grapes —
p. 29*. Tap **p. 29**: the reader opens the book, goes to the page that
really has those words, scrolls to them and makes them glow. The same works
in tables, in lists, for plain "page 29" text, and inside saved notes.

## How a mention becomes a link

1. **Chat writes it on purpose** — the prompt tells it to write every page it
   mentions as `[p. 29](page:29 "a few exact words from that spot")`, and to
   add the book's id when several books are loaded:
   `[p. 29](page:<book id>:29 "…")`. The words are what make the jump exact:
   the page numbers Chat knows are estimates (from a chapter's page range),
   so the reader looks for the words and goes where they are.
2. **Plain text is linked as a backup** — `remarkPageMentions`
   (`src/lib/pageLinks.ts`) turns "page 29", "Page 29", "p. 29", "pg. 7",
   "pp. 29–31", "pages 4-6" into links (the first page of a range). Not "29
   pages", "homepage 2", "page 3.5", or anything in code. Without words it
   opens that page.

Which book: the link's own id (full or the first 8 characters), else the
book(s) the text is about — in Chat, the books that went with that reply
(its receipt), or for older replies the books loaded now, or the book being
discussed; in a note, the books its locations point at. One book → it opens
straight away. Several → a small menu asks which. None → the mention stays
plain text, never a dead link.

## The jump

The link calls the existing `openPassage(app, bookId, page, quote)` from
`docs/note-passage-links.md`. The reader (`PdfViewer.tsx`) now looks for the
words through the **whole book**, nearest pages first — before, it gave up
after 8 pages either side. That matters because a page number from a model,
or a printed page number, can be far from the file's page (front matter, a
converted EPUB). After 17 pages it shows "Looking through the book for those
words…". A newer tap cancels an older search. Not found anywhere: it stays
on the page asked for and says so.

## Other places

- **Read aloud** says "p. 29", not the link (`markdownLinksToText`).
- **Copy** already copies just the label (`markdownToPlain`).
- **Workspace** items render page links as plain words (no reader scope
  there yet).
- Link safety: `safeUrlTransform` lets `page:` through for `href` only (never
  `src`); `page:` links are never navigated to — the renderer draws a button.

## Research behind it (2026-12-21)

- **LLM citation APIs** return page + cited text, not character offsets.
  Anthropic Citations gives `page_location` with `cited_text` and
  `start_page_number` (1-indexed) / `end_page_number` (exclusive). This app's
  contract is the same: the model supplies the page and the words, and the
  app finds them. Models can't count characters, so they never give offsets.
- **Current open-source "chat with your PDF" apps** (late 2026: PaperChat
  PR #6, CiteLens, PageCite, DocuChat) converge on the same pattern: a
  structured citation (page + quote) stored with the message, a clickable
  chip, and the frontend matching the quote against the pdf.js text layer to
  open the page and highlight it. PageCite also checks the quote in code
  instead of trusting it. Here, the quote is checked by the reader finding it
  on the page. If it isn't found, the reader says so.
- **Printed page vs file page**: PDF page labels (`getPageLabels()` in
  pdf.js, one label per 0-based index or `null`) differ from file pages. The
  app's converted books rarely carry labels, so the jump relies on the words,
  not the number, and searches the whole book.
- **Markdown**: react-markdown's `urlTransform` + a custom `a` component is
  the supported way to keep a custom scheme (`page:`) and render it as an
  in-app control. A remark plugin does the plain-text linking. Both run inside
  tables, because GFM table cells are ordinary inline text to remark.
- **Tap target**: the link keeps the line height (no reflow) and its tap area
  reaches past the glyphs with an absolutely positioned `::after` (WCAG 2.5.8
  target spacing).

Sources: platform.claude.com/docs/build-with-claude/citations ·
github.com/MerubS/PaperChat/pull/6 · github.com/mayur777-ui/CiteLens ·
github.com/SomayajuluSharma/pagecite · github.com/zubairali001/docuchat ·
nutrient.io/guides/pdf-page-labels · react-markdown readme (urlTransform).

## Checked

- Unit tests `src/test/pageLinks.test.tsx` (13): href parsing, URL safety,
  mention finding and look-alikes, book resolution, speech text, and rendered
  links (written link with quote, table cell, link naming another book, no
  book → plain text, several books → asks, code untouched). Full suite passes.
- Lab `#/arena-lab?reader&pagelinks` with `docs/page-links/shoot.mjs`
  (headless Chromium, 360×780 phone, 476×506 tile, 956×506): tapped each of
  4 links; all 12 land on the right page; a link whose page estimate is off
  by 2 (p. 1 → words on p. 3) lands on page 3 with the words lit.
- **Not yet:** a real signed-in chat with a real model writing the links,
  and a real phone.
