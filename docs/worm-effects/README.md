# Worm effects — each room's law, applied to the worm

Built 2026-12-08/09 on `new1`. Until now a theme could only recolour the worm.
Each theme's room has one law of physics (`docs/theme-rooms/README.md`); the
worm was the one thing in the room the law did not touch. Now each theme has an
**effect**: two small canvases round the worm (one under, one over) that are
handed its live pose every frame and draw what the room's law does to it.

Every effect is driven by numbers the worm already had: the voice envelope that
opens the jaw, the delay line that carries each syllable down the beads, the
breath curve, the thought pulses, blinks, the spine.

| Theme | The worm is | What you notice |
|---|---|---|
| Bookworm Studio | **a neon sign; the voice is the current** | Seven tubes wired from the head down. A syllable is a pulse of light that leaves the head and runs down the body and along the wet street. It strikes on like a real tube (2–5 flashes, then overshoot); the cyan side starts lavender and warms. When the voice trails off the tail gutters first. `oops` is one failing tube. When it rains in Vegas you see the rain only where the worm's light reaches it, in the colour of the side it falls past, with ripples in the light pool. |
| Aurora | **breathing in the cold** | Its breath is visible, and when it speaks the vapour IS the voice: louder words carry further, consonants burst, and the last of each breath freezes into a crystal or two. Thought pulses leave through the feelers as aurora curtains, as tall as tonight's Kp. A cheer throws a corona and diamond dust. Left alone, hoar frost creeps along the floor in six-fold ferns; one word or a touch melts it. |
| Dexter's Lab | **the specimen** | Live dimension lines in drafting convention read its real length, head lean and the diameter of whichever bead the voice is swelling. Thinking shows a curvature comb and osculating circle. An EEG strip where every squiggle is a real signal: alpha at rest, beta (and pink) when thinking, spindles asleep, a hump for each blink, fuzz for speech. A tool starting x-rays the actual rig. When it settles the numbers stop: a finished drawing. |
| Fruit Stripe | **made of gum** | While it thinks it blows a bubble (a 32-point membrane with pressure, paling as it thins). When the answer lands the bubble pops into strings that stick to its face and get reeled back in. Stripes on the beads pale where the voice stretches them and lose colour as the room's flavour fades. |
| Desolate Lab | **gathering dust** | Stillness gathers dust on every top-facing edge, on the room's own 80 s clock. Movement shakes it off as motes in a light shaft, speech blows it, a touch wipes it. Fast moves leave phosphor afterglow. Waking strikes the tube overhead like a glow-starter. |
| Scriptorium | **a living illumination** | Gilded beads whose flakes flash as the body tilts, so speech sends a glint down it. A cast shadow from the sun's real position by day; by night a candle that stands still until the worm's own voice disturbs it. While it speaks a pen writes beside it in iron-gall ink that goes down pale and darkens. `oops` leaves expunction dots and a blot; a cheer grows a foliate border. |

Stills are in `shots/`.

## How it is put together

- `src/lib/sprite/wormFx.ts` — the interface (`WormFxFactory`, host, frame),
  the rules, and shared helpers (curl noise, mouth/bead/feeler positions, the
  silhouette as a canvas path).
- `src/lib/sprite/fx/<name>Fx.ts` — one per theme, each its own lazy chunk
  (4–9 kB gzipped), each with a pure simulation and a test
  (`src/test/wormFx.<name>.test.ts`). `fx/index.ts` maps theme → effect.
- `src/components/ThemedWorm.tsx` — picks the effect for the theme. Chat uses
  it. `BookWorm.tsx` itself still knows nothing about themes: with no `fx`
  prop it is the bare SVG it always was (the pocket screen, onboarding,
  Settings, and Equilibrium's copy).
- `wormAnimator.ts` gained `signals` (alive, voice, breath, blink, think),
  rewritten each step. Additive; nothing in the drawing reads it.
- Each SVG shape now carries `data-k`, so an effect can restyle one shape.

## Rules every effect holds

- **It stops.** The frame loop runs until the animator and the effect both
  report settled. Everything that travels is gated on the worm's motion budget
  (4.8 s after the last event) and is gone when it is spent.
- **Slow is a tick.** Dust, frost and the sun's shadow ask for one frame now
  and then (`host.later`); they never hold the loop open.
- **Calm / reduced motion means still.** A steady glow, the dust cap, a fixed
  highlight; nothing that travels, and beats are not delivered.
- Canvases are `aria-hidden`, `pointer-events: none`; nothing is written to
  `:root`; no canvas `filter` or `shadowBlur` per frame (sprites are baked).
- The canvases reach 118 view units left and 96 up, 8 right and none down:
  the worm is docked in the transcript's bottom-right corner, which clips.

## Looking at it

    npx vite --port 8093 --strictPort
    http://localhost:8093/?theme=aurora#/arena-lab?worm

Every mood and beat is on a button. For stills, script a scene (it runs
synchronously, because headless browsers do not drive animation frames):
`?theme=fruit-stripe&seq=think@3,idle@0.16#/arena-lab?worm`. Steps are
`mood@seconds` or a beat (`pet pop nod clause topic glint`).

| Theme | Pins |
|---|---|
| Bookworm Studio | `room=rain\|clear`, `wormfx=rain\|dead\|strike` |
| Aurora | `auroraSky=day\|dusk\|night`, `auroraKp=1..9`, `wormfx=frost` |
| Dexter's Lab | `wormfx=xray\|comb` |
| Fruit Stripe | `wormfx=bubble\|stale\|fresh\|still` |
| Desolate Lab | `wormfx=thick\|clean\|strike` |
| Scriptorium | `hours=day\|night\|dusk\|HH:MM`, `wormfx=written\|border\|ruled` |

## Where the ideas came from

Two research passes (web platform state, late 2026; and the physics of each
room's material) fed the designs. What was used: baked-sprite additive bloom
in place of live blur (Safari's canvas has no `filter`); curl noise for vapour
(Bridson 2007); pose ring-buffer phosphor decay in place of the translucent
fill trick (which never reaches zero in 8 bits, so the loop would never
stop); real neon strike and starvation behaviour; top-facing dust
accumulation (Hsu & Wong 1995); thin-film opacity `1 − exp(−μh)` and the slow
petal pop of a viscoelastic film; the single-candle finding that a lone flame
is steady until disturbed; iron-gall ink's pale-to-black oxidation; ASME
dimensioning and CAD curvature combs; EEG band conventions. What was looked
at and left: WebGPU / HDR canvas (uneven on mid-range Android), HTML-in-canvas
and `backdrop-filter: url()` refraction (Chromium only), a WebGL context per
worm.

## Not seen yet

- Nothing was run on a real phone, in Safari, or signed in with a real voice;
  speech in the lab is a synthetic syllable envelope.
- Motion was judged from stills stepped at 60 fps, and one headless pass of
  the live loop per theme that logged no errors. Nobody has watched it move.
- Frame time is unmeasured.
- Reduced motion was looked at once per theme in a headless browser with the
  setting forced on (speak, then think): each holds its still state and
  nothing travels. Not checked on a device.
- Slow clocks (dust over 80 s, frost over a minute, the sun's shadow) were
  only seen pinned, never watched in real time.

## Known warts

- Bookworm Studio: while the effect is mounted its tube colours override the
  body's tired-worm dulling (`--worm-grime`).
- Dexter's Lab: in `oops` the lean arc is cut by the right edge and the
  reticle plate briefly covers the tail's extension line.
- Desolate Lab: thick dust can drape over an eye on a strongly tilted head;
  the nightcap is not treated as an occluder; the afterglow on waking is heavy.
- Scriptorium: the light direction is chosen so the shadow falls where there
  is room to draw it (up-left), not matched to the room's window or the
  carried candle. Hemisphere is assumed north.
- Fruit Stripe: a full-size bubble on the 64 px worm overlaps the corner of
  the nearest chat bubble.
- Onboarding's worm and the Settings row are still the plain worm: the effects
  are laid out for the docked corner.
- Equilibrium's copy of the worm (`scripts/sync-worm.sh` there) needs
  `wormFx.ts` copied too next time it syncs, since `BookWorm.tsx` imports it.
