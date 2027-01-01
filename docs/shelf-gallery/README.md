# The shelf gallery (2027-01-01)

The Library tab is a row of bookcases. Swipe through them, tap one, and it
opens: its books come off the planks, turn from spine to cover and settle into
a grid. Closing is the same trip backwards, and it can be turned round halfway.

It replaces the one-page deck (shelf name, options, slots, tidy-up card, sort
row, filter row and every book, all at once).

| Where | What |
| --- | --- |
| `src/components/ShelfGallery.tsx` | the bookcases, swipe, mouse drag, keys, dots |
| `src/components/LibraryDeck.tsx` | what is open, and everything inside an open shelf |
| `src/lib/bookFlight.ts` | books leaving and returning |
| `src/lib/shelfLayout.ts` | which books stand how on a plank; springs; where a throw lands |
| `src/styles/shelf-gallery.css` | all of its looks; planks come from each theme (`arena.css`) |

## Where things went

- **All books** is a bookcase. Filters, sorting and tidy-up are inside it.
- **New shelf** is the empty place at the end. Making one opens it, ready to fill.
- **Adding books** is done on the shelf ("Add"): every book, tap to put on or off.
- **From All books**, a book's menu has "Shelves".
- **Ask Chat** is on the open shelf, as before, and picks books as before.
- **More than six shelves** brings a list button next to the dots.
- Covers and List are two other ways to look at the same books. The switch
  (`LibraryViewSwitch`) is in every view; it replaced the "simple library",
  which hid it.

## What the research said, and what was done with it

- Carousels hide things. People need to see part of the next item, and reach any
  item in 3 or 4 steps ([NN/g](https://www.nngroup.com/articles/mobile-carousels/)).
  So: neighbours always show an edge, the dots can be slid along, and there is a
  list. Nothing vital is only in a slide
  ([Baymard](https://baymard.com/blog/homepage-carousel)).
- Game menus: focus should be noticeable without making the eye chase it, an
  interrupted move must end on the current choice, and the biggest movement is
  kept for the biggest event
  ([uianimation.com](https://uianimation.com/blog/game-menu-ui-motion/)). So:
  the middle bookcase lights up; only opening gets the big move.
- Throws: land where the throw would have coasted to, and carry the finger's
  speed into the spring ([Hello Mat](https://hello-mat.com/design-engineering/carousel-component)).
  On touch the browser's own scrolling and snapping does this; `landOn` does it
  for a mouse and for very short flicks.
- Scroll-linked CSS works in Chrome/Edge 115, Safari 26 and Firefox 159
  ([InfoQ](https://www.infoq.com/news/2026/12/firefox-159-scroll-animations/)).
  Older browsers get the same keyframes held still by script (`data-by-hand`).
- View Transitions were not used: they animate pictures of the page, and what
  was needed is real cards that can be tapped as they land and turned back.
- Roles and keys follow the
  [WAI-ARIA carousel pattern](https://www.w3.org/WAI/ARIA/apg/patterns/carousel/).

No study was found that compares carousels with lists in game menus, or tests
how long such movements should last. The timings here are judgement.

## Rules that keep it smooth

1. Move only `transform` and `opacity`.
2. Bookcases more than four away are hidden and do not animate (`data-far`).
   Without this, 40 shelves meant about 220 layers in every frame.
3. Bookcases are filled in a transition, after the swipe has had its frame.
4. The hop is only for the shelf you stop on (`data-rest`).
5. A flying card must not be flattened: no `clip-path`, `filter` or `overflow`
   on `.cc-card[data-flying]`, or the spine hinged to it disappears.
6. A flight ends inside `flushSync`. A frame later and the books flash.

Measured headless, no graphics card, development React, processor slowed 4×
(`frames.mjs`). The browser draws at most one frame each 16.7 ms.

| | 95% of frames under | longest |
| --- | --- | --- |
| swipe past 8, 18 books | 50 ms | 117 ms |
| open a shelf, 18 books | 33 ms | 83 ms |
| swipe past 8, 600 books on 40 shelves | 100 ms | 283 ms |
| open All books, 600 books | 33 ms | 733 ms |

Not slowed down, 600 books: swipe 17 ms / 50 ms, open 50 ms / 67 ms.

Taken on a busy computer, so the swipe numbers vary a lot from run to run (33 to
117 ms). An earlier version of this table said 17 ms for opening a shelf: the
script had landed on the empty "New shelf" place and opened no books.

## A movement for each theme

`src/styles/shelf-motion.css`. The swipe is the same everywhere; what the
bookcases do on the way belongs to the theme.

| Theme | Movement |
| --- | --- |
| Bookworm Studio | Signs along the Strip turn to face you; the neon strikes when you stop |
| Aurora | Shelves rise and set round the pole |
| Dexter's Lab | Each bookcase is a secret door, hinged on its inner edge |
| Fruit Stripe | Pulled like gum, snapping square |
| Desolate Lab | Archive stacks on rails; the light comes on |
| Scriptorium | Raised from a reading desk; a deeper dark by night |

Rules for a new one are at the top of that file. With "reduce motion" on,
nothing turns and no book hops (before 2027-01-02 the books still did).

## Checking it

    npx vite --port 8093 --strictPort
    node docs/shelf-gallery/drive.mjs docs/shelf-gallery/behave.mjs phone,desk,split
    OUT=/tmp/shots node docs/shelf-gallery/drive.mjs docs/shelf-gallery/shots.mjs
    SLOW=4 URL_='http://localhost:8093/#/arena-lab?library&many' node docs/shelf-gallery/drive.mjs docs/shelf-gallery/frames.mjs phone

A theme can be named last: `THEME_KEY=cc-theme node … shots.mjs phone aurora`.
`docs/library-audit/shoot.mjs` and `docs/shelf-pick/shoot.mjs` drive the old
page and no longer find their buttons.

Not tried: a real phone, Safari, Firefox, or a signed-in library.
