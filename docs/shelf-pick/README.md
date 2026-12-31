# Choosing books for Chat from a shelf

**2026-12-20.** In the Library, "Ask Chat" on a shelf no longer loads the
whole shelf straight away. The shelf's books turn into toggles in place, and
you choose which ones go to Chat.

## How it works

1. Open a shelf and press **Ask Chat**. The books deal in as toggles. They
   start picked: every book, or the first eight on a bigger shelf. If Chat
   already has this shelf, they start as Chat has them.
2. Tap a book to leave it out (it greys and sinks) or put it back (it stands
   up with a badge). **All / None** flips them all. A ninth pick is refused:
   the card shakes and the line says Chat reads 8 at a time.
3. **Ask Chat · n** loads the shelf with the unpicked books left out. The
   picked cards lift off the shelf (260 ms), then Chat opens. **Cancel** or
   Escape puts the shelf back and loads nothing.
4. A shelf with one book skips the choice and goes straight to Chat.

The choice is stored as the shelf selection's `excludedIds`. That is the
same field Chat's own book picker already writes, so the chips, the book
picker and Undo all show what you chose. `LoadAction` `shelf` takes an
optional `excludedIds` (`src/lib/counselFocus.ts`).

One book: tap its card and press **Ask Chat** (2026-12-25; before that it was
only behind Info). The list view has the same button on every row. It loads
that book alone, keeps the notebook, and the message offers Undo.

## Motion, per theme

The base layer is in `src/styles/arena.css` under "Choosing books for Chat".
Springs are CSS `linear()` curves: an underdamped spring sampled at 25
points, with a `cubic-bezier` fallback declared first. Only transform,
opacity and filter animate. Individual `translate` / `scale` properties keep
the deal-in and the lift-off from fighting the picked/left-out `transform`.
Android gets an 8 ms buzz per tap (`navigator.vibrate`).

| Theme | Badge | Flourish |
|---|---|---|
| Bookworm Studio | neon dot | the frame strikes like a neon tube (two flickers) |
| Aurora | glass bead, teal→violet | soft sky-coloured glow ring |
| Desolate Lab | square tag, clicks on in steps | one stepped scan line down the cover, no bounce |
| Dexter's Lab | fat ink outline | big boing, the card tilts |
| Fruit Stripe | lemon sticker, slapped on at 12° | hard ink shadow ring |
| Scriptorium | red wax seal | the seal is pressed down from above, no bounce; gilt ring |

With reduced motion turned on, nothing moves. The badge, grey and ring
still show the choice.

## Research behind it

- Same-document View Transitions are Baseline as of Firefox 144 (Oct 2025),
  but React 18 has no `<ViewTransition>`. The cards change in place rather
  than between screens, so plain CSS animation was the simpler, sturdier
  choice. ([web.dev](https://web.dev/blog/same-document-view-transitions-are-now-baseline-newly-available))
- `linear()` easing is Baseline (Chrome 113, Firefox 112, Safari 17.2), and
  is the recommended way to get real spring and bounce curves in CSS.
  ([Chrome](https://developer.chrome.com/docs/css-ui/css-linear-easing-function))
- Mobile multi-select: make the whole item the target, not a small
  checkbox. Show a live count, offer select-all, and state the maximum.
  ([UX Movement](https://uxmovement.substack.com/p/how-to-make-18-checkboxes-selectable),
  [Balsamiq](https://balsamiq.com/learn/checkboxes/))

## Checking it

- Tests: `src/test/libraryDeck.test.tsx` ("choosing which of a shelf's books
  go to Chat") and `src/test/counselFocus.test.ts`.
- See it: dev-only `#/arena-lab?library`. Shots in `shots/`, re-take with
  `shoot.mjs` (needs `npx vite --port 8094 --strictPort`; pass `PROFILE=<dir>`).
- Never run signed in, never on a real phone.
