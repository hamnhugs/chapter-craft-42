# Chat tables that fit any screen

2026-12-21. A table in a Chat reply came out scrambled on a phone screen recording.

## What was wrong

1. **Markdown tables were never tables.** react-markdown 10 parses CommonMark only; tables are a
   GitHub-flavoured extension that needs `remark-gfm` (v4 for react-markdown 9/10). Chat did not load
   it, so a model's `| a | b |` table rendered as raw pipe text that wrapped into a mess.
2. **The chat bubble forced every table to `display: block`** (`[&_table]:block …` in ChatPanel) and
   set `overflow-wrap: anywhere`, which broke narrow columns letter by letter.
3. Structured `table` / `comparison` blocks only scrolled sideways, which hides columns on a phone
   and in a recording.

## What it does now

- `SafeMarkdown` (Chat) loads `remark-gfm` plus `rehypeResponsiveTables`, which labels every cell
  with its column header (`data-label`) and restores ARIA table roles.
- Every table sits in a `TableBox` (`src/lib/responsiveTable.tsx`): an outer box that measures its
  own width (CSS container query) and an inner scroller that is focusable and named.
- **Wide box:** a normal table. If it still does not fit, it scrolls sideways inside its own box,
  never the page.
- **Narrow box (< 34rem) with 3+ columns:** each row becomes a card. The first column is the card
  title, and the other columns are "Label  value" lines. 1–2 column tables already fit a phone and
  stay tables.
- Structured blocks use the same `DataTable`, and a comparison's row label becomes the card title.

Lab: `#/arena-lab?tables` (add `&tab=Chat` on a phone width). Tests: `src/test/chatTables.test.tsx`.

## Why these methods (research, 2026-12-21)

- **Container query, not a media query:** the layout follows the space the table actually has, so it
  also works in split screen, the 476px half-tile, and side panels. Supported in Chrome/Android
  WebView 105+, Safari 16+, and Firefox 110+. Older browsers get the scrolling table.
- **Gotcha:** `container-type: inline-size` makes the box report zero width of its own, so inside a
  shrink-to-fit chat bubble the table collapsed to a sliver. The fix is a definite `width: 48rem` plus
  `max-width: 100%`. A query also cannot restyle the box it measures, hence the separate inner
  scroller.
- **Semantics:** Safari/VoiceOver can drop table meaning when CSS changes a table's `display`, so the
  table carries explicit `role="table|rowgroup|row|columnheader|cell"`. The header row is visually
  hidden in card mode, not `display: none`, so screen readers keep it.
- **Scrollable region:** `role="region"`, an `aria-label`, and `tabindex="0"`, so keyboard users can
  scroll it (WCAG 2.1.1). WCAG 1.4.10 Reflow exempts data tables from the no-horizontal-scroll rule,
  but only the table, not the page.

Sources: [unified: tables in remark](https://unifiedjs.com/learn/recipe/remark-table/) ·
[Adrian Roselli: tables, CSS display and ARIA](https://adrianroselli.com/2018/02/tables-css-display-properties-and-aria.html) ·
[Adrian Roselli: under-engineered responsive tables](https://adrianroselli.com/2020/11/under-engineered-responsive-tables.html) ·
[Smashing: accessible responsive table patterns](https://www.smashingmagazine.com/2022/12/accessible-front-end-patterns-responsive-tables-part1/) ·
[Data table accessibility in 2024](https://zellwk.com/blog/2024-05-08-data-table-accessibility-2024/) ·
[Responsive tables without breaking semantics](https://handoff.design/responsive-design/responsive-data-tables/)
