# Speed audit — 2026-12-09

Branch `speed-audit`, cut from `new1` at `fb99e41`. The brief: make the live
app faster without changing a feature. Everything below was measured on this
machine in headless Chromium against production-style builds of the commit
before and the commit after, served the way Vercel serves them (Brotli, the
same cache headers). The research behind the choices is in
`reports/Speeding up a Vite React app.md` (notes in `research_notes/`).

## What changed, and what it bought

| | Before | After |
|---|---|---|
| First visit, bytes downloaded | 2,227 kB | 1,229 kB |
| Script needed before the first screen (Brotli/gzip) | 899 kB | 688 kB |
| Icon font | 1,147 kB | 104 kB |
| First paint, phone-like (4× CPU slowdown, ~9 Mbps, 150 ms latency) | 2.3 s | 1.9 s |
| Icons drawn (until then they show as words: "menu_book") | 4.8 s | 3.4 s |
| Chat usable, repeat visit, same throttling | 2.6–2.7 s | 1.9–2.4 s |
| Repeat visit: files re-checked with the server | all of them | index.html only |
| Idle, Bookworm Studio, day: main-thread work per 3 s | ~610 ms | ~125 ms |
| Idle, Bookworm Studio, night | ~830 ms | ~180 ms |
| Idle, Fruit Stripe | ~170 ms | ~60 ms |
| One keystroke in the Chat composer, 4× CPU slowdown | 151 ms of script | 42 ms |
| Whole-page re-style per keystroke | every keystroke | never |
| Slowest key press in that run | 264 ms | 112 ms |

The idle rows are the browser's style, paint and timer work with nobody
touching the app, without CPU slowdown. A phone is roughly four times slower,
so the "before" numbers there mean a main thread that was mostly busy doing
nothing.

### 1. The page re-styled itself on every keystroke (`:root:has()`)

The theme rooms asked page-wide questions with `:root:has(...)`: is the reader
open, is it raining in the sky, is the gum stale. A `:has()` on the root
element makes the browser treat any change anywhere as possibly changing the
answer, and re-style every element to find out: ~1,000 elements, 13 ms on this
desktop, on every keystroke in the composer, in every theme.

Those questions are now answered by attributes on `<html>` (`data-cc-reader`,
`data-cc-sky-phase`, `data-cc-sky-rain`, `data-cc-bw-room`, `data-cc-dl-band`,
`data-cc-fsr-flavor|pinned|snapped`), written by the components that own the
state (`src/lib/rootFlag.tsx`). The elements keep their own attributes; code
that looks for `[data-reader-bar]` is untouched. Each rewritten rule keeps its
old specificity (that is what the `:root:root` repeats are for). Computed
styles were compared before and after across 12 theme/state combinations
(rain, clear, night, dusk, reader open, stale/fresh gum, Dexter's beta band):
identical.

**Rule for new rooms:** never `:root:has()`. Mirror the state with
`setRootFlag` / `<RootFlag>`.

### 2. The sky in the top bar never rested

Bookworm Studio's Vegas sky has ~155 CSS animations on SVG shapes (100 stars,
51 windows, the sphere, the marquee). The browser cannot hand those to the
compositor, so it re-styled all of them on the main thread 60 times a second
for as long as the app was open. `steps()` does not help; it was tried.

`src/lib/slowAnimations.ts` pauses the named animations and moves them along
by hand: slow fades 10 times a second, the marquee 30. Same keyframes, same
staggering, same reduced-motion behaviour. The stars are also not drawn by day
(their opacity is zero then). Fruit Stripe's wordmark and star and Aurora's
wordmark shimmer get the same treatment from `HeaderArt.tsx`.

### 3. Chat re-parsed every message on every keystroke

`ReactMarkdown` parses on each render, and Chat re-renders on each keystroke
and each streamed chunk. `SafeMarkdown` (in `lib/markdownSafety.tsx`) is the
same component with both safety layers, memoised: a message whose text has not
changed is not parsed again. The saving grows with the length of the chat.

### 4. Less to download before the first screen

- **Icon font.** The full Material Symbols font is 1.1 MB. The build now asks
  Google for only the icons the source uses (348 today → 104 kB), worked out
  from the source on every build (`scripts/fontLinks.ts`), so the list cannot
  go stale. All 348 were checked to draw as icons in the built app.
- **Fonts are linked from the page**, not `@import`ed from the stylesheet, so
  the browser asks for them at once instead of after the 51 kB stylesheet.
- **pdf.js left startup** (375 kB). It was there twice over: imported at the
  top of the chapter and figure scanners, and dragged in because the
  `manualChunks` object form moves a package's dependencies into its chunk, so
  the pdf chunk held `clsx` and every screen imported it.
- **Library, Read and Notebooks are their own downloads.** Chat is home and
  stays in the startup script. The other tabs are fetched in the background
  as soon as the app is idle and again as a finger lands on the dock; once
  fetched, a tab opens with no placeholder (checked). On Data Saver they are
  fetched when opened.

### 5. Repeat visits

`vercel.json` now marks `/assets/*` immutable for a year (the names are
content hashes). The live site was sending `max-age=0, must-revalidate` for
every file, so each visit re-checked each one. A missing asset now answers 404
instead of the app's HTML; `lazyFresh` already reloads onto a new build.

### 6. One library load, not three

The Supabase client announces the signed-in user three times at startup
(SIGNED_IN, INITIAL_SESSION, getSession), each as a newly parsed object.
Everything keyed on `user` saw three users and started the library, chapter,
shelf and notebook reads three times, opening and closing the live-updates
channel each time. `useAuth` now keeps the object it has when an identical one
arrives within five seconds. Confirmed against the client in a test harness;
**not** watched in a signed-in session.

### 7. The worm (asked for alongside the audit)

On a phone the worm's tappable area was its ink: 2–8 px wide. A tap meant for
it landed on the chat bubble underneath, which answered instead (the neon edge
lit, four quick taps opened the Copy panel). It now has a transparent pad
round the body, about 35 × 50 px on a phone. Taps on the pad pet the worm and
do not reach the bubble; the corners of its box still pass through.

This is my reading of "bubble animations get in the way of the worm". Nothing
was found sitting on top of the worm. If the trouble is something else, it is
still there.

## Not done, and why

1. **Coming back to the tab reloads the library.** The client fires SIGNED_IN
   on every return, with a new user object, and the library, chapters, shelves
   and notebooks are read again (the Library shows its loading state). It is
   also the only thing that picks up changes made on another device, so it was
   left. Deciding it is Manny's call.
2. **The stylesheet is 273 kB (51 kB compressed)** and holds all six themes.
   Splitting it per theme risks a flash of the wrong theme at startup.
3. **acorn (the code parser, ~230 kB of source), zod and `chatTools.ts`
   (400 kB of source, mostly tool text) are still in the startup script.**
   The parser is used by synchronous functions in the tool sandbox's security
   gate; making them wait for a download changes code that fails closed today.
4. **The composer's auto-grow** reads layout on every keystroke, and each key
   still re-renders the 2,200-line `ChatPanel`. Moving the input into its own
   component would take most of what is left of the per-key cost.
5. **Aurora.** The room's sky is a permanent 60-request-a-second loop by
   design (capped, paused in the reader). Separately, the worm's frost in
   `auroraFx.ts` re-arms its timer every frame while idle (`waiting` is reset
   on the line after it is set), so dozens of timers pile up and the frost
   grows in ~5 s, not the 50 s its constants say. Left alone: fixing it
   changes what the frost looks like.
6. **Server side, not looked at:** whether cover URLs are re-signed on every
   load (which defeats the browser cache), row-level-security policy shape,
   and `Access-Control-Max-Age` on the Edge Functions (without it every chat
   and speech call pays an extra round trip after 5 s of quiet). These need
   the Supabase dashboard.
7. **Each of the 25 `useAuth()` callers** keeps its own subscription. One
   shared store would be tidier; the gain is small.
8. **A service worker** was considered and rejected: with immutable assets a
   repeat visit already costs one request, and the last one caused reload
   loops.

## Not verified

- Nothing was run signed in, on a real phone, in Safari or Firefox. All
  timings are headless Chromium on this desktop, with software rendering, so
  paint costs are overstated and absolute numbers will differ on a device.
  The before/after ratios are what to trust.
- `slowAnimations` uses the Web Animations API (`getAnimations`, `pause`,
  `currentTime`). Where it is missing the animations simply run as before.
  Not checked in Safari.
- The 10-per-second sky was compared by reading animation state, not by eye.
- Google returns the full icon font without complaint if the icon list grows
  too long (seen at 616 names; 400 is fine). Past 400 the build asks for the
  full font and prints a warning.
- An icon whose name arrives from outside the source (a database row, a
  model's reply) would show as text. Nothing does that today.
- The immutable header and the 404 for missing assets take effect on Vercel
  only after a deploy; they were exercised on a local stand-in.

## Measuring again

The scripts were throwaway. To repeat: build both commits with
`NODE_ENV=development npx vite build` (that keeps the `#/arena-lab` pages in a
production build), serve each with Brotli and the cache headers above, and
drive `#/arena-lab?chat` with Chrome DevTools Protocol tracing
(`devtools.timeline`): count `UpdateLayoutTree` and its `elementCount` while
idle and while typing. A count of ~60 a second at rest, or an `elementCount`
near the size of the page on a keystroke, is the thing to look for.
