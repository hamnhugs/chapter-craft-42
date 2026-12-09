# Theme rooms — six themes, six laws

Built 2026-12-08 on `new1`. Until now only Scriptorium did anything below the
app bar: the other five themes were a header piece over a recoloured app.
Each now has a **room** — a layer over (or under) the whole app where one law
of physics lives that no other theme shares.

| Theme | Law | What you notice |
|---|---|---|
| Bookworm Studio | **Neon** — the signs light the street | Edges of panels, cards and fields light magenta/cyan/gold as the pointer comes near. Marquee bulbs chase round primary actions; the active dock tab keeps its ring. Menus strike on like a tube. The dock is wet pavement; when the live Vegas sky reports rain, it rains on the glass. Two faint kliegs sweep at night. |
| Aurora | **Sky** — the sky is over everything | A WebGL aurora (curtains with rays, driven by the same Kp and hour as the app bar) behind the whole app. Shelf, composer, dock and replies are frosted ice over it. Curtains lean slightly toward the pointer. Menus condense like breath. |
| Dexter's Lab | **Measurement** — everything is measured | One cyan reticle springs from control to control on hover and keyboard focus and reads out what it locked (`BTN 138×48`). Rulers along the top and left with a cursor on the pointer. A small arc on primary presses. Menus are scanned in. Goes pink when the header EEG reads beta. |
| Fruit Stripe | **Flavor** — strongest when fresh | Foil on buttons, badges and the tag answers the pointer. Book cards peel a corner like stickers. Leave it idle and the stripes lose their colour until the tag reads "CHEW AGAIN?"; any action snaps it back with a burst of crystals. Cards stick on as they scroll in. |
| Desolate Lab | **Dust** — nobody has been here | A thin layer of dust lies on everything; the pointer or a finger wipes it and throws motes; it settles back over 80 s. The room strikes on like a failing fluorescent. Menus open like a CRT. Headings type on. Corners are cut like stamped steel. |
| Scriptorium | **Light** | Unchanged — see `docs/scriptorium-theme.md`. |

Shots are in `shots/`.

## How it is put together

- `src/components/themes/ThemeAmbient.tsx` picks the room for the theme. The
  five new rooms are `React.lazy` chunks (2–10 kB each plus 3–12 kB of CSS), so
  a reader only downloads the room they are in.
- Each room is `<Theme>Room.tsx` + `src/styles/themes/<theme>-room.css` + a
  pure-logic module with a test (`src/test/<theme>Room.test.ts`). No room
  touches `index.css` or `themes.ts`; each overrides its theme's skin from its
  own stylesheet.
- Shared: `roomPointer.ts` (eased pointer that stops when it arrives; touch,
  focus and reduced motion handled once) and `rooms.css` (spring easings as
  `linear()` curves, the `.cc-room` layer).
- Techniques used where they earned it: WebGL shader, `corner-shape`
  (squircle / bevel / superellipse, progressive), scroll-driven animation
  (`view()`), `@property`, `linear()` springs, OKLCH and `color-mix`,
  `text-wrap: balance / pretty`, `backdrop-filter`.

## Rules every room holds

- Layers are `aria-hidden` and `pointer-events: none`.
- Text clears WCAG AA under whatever the room lays over it. Each room keeps
  its peak alphas in one exported constant and its test composites them over
  the theme's tokens.
- Nothing is written per frame to `:root`.
- Reduced motion: everything holds still.
- Over the reader (`[data-reader-bar]`) the room stands down.
- Loops stop when the tab is hidden; a still pointer costs nothing.

## Looking at it

    npx vite --port 8093 --strictPort
    http://localhost:8093/?room=rain#/arena-lab?library

| Theme | Preview params |
|---|---|
| Bookworm Studio | `?room=rain`, `?room=clear` |
| Aurora | `?auroraSky=day\|dusk\|night&auroraKp=1..9` |
| Dexter's Lab | `?room=spark` |
| Fruit Stripe | `?room=stale`, `?room=fresh` |
| Desolate Lab | `?room=thick`, `?room=clean` |

Headless Chromium reports `hover: none`, so hover effects (peel, marquee
chase) do not show in a plain screenshot.

## Changes outside the rooms' own layers

- **Desolate Lab secondary text is lighter**: `--muted-foreground` and
  `--outline` go from `#8e9192` to `#a0a3a4`. The old grey sat at 4.52:1 on
  raised plates, which left no room for any dust.
- **Bookworm Studio**: text fields are more opaque (0.55 → 0.92); menus and
  dialogs fade in with the strike instead of zooming.
- **Aurora**: the app shell is transparent so the sky shows through.

## Not seen yet

- Nothing was run on a real phone, in Safari, or on a real GPU (the aurora's
  frame time is unmeasured; it renders at half resolution, 30 fps).
- Reduced motion is implemented in every room but was not watched.
- Motion was judged from stills: the reticle's travel, the tube strike, the
  fluorescent strike, the sticker slap and the 90 s flavor fade were confirmed
  running but never watched in real time.
- At its legible strength Desolate Lab's wiped trail is subtle; `?room=thick`
  shows the idea at 10×.
- Known wart: at 476 px wide, Dexter's readout plate overlaps the control
  below a wide input by a few pixels.
