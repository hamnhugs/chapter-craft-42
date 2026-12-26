# Living bars: the context bar, one per theme

Built 2026-12-25. The bar under the worm shows how much room is left in the
chat (`docs/context-meter`). Each theme now has its own, made of its room's
material and obeying its room's law, and it is tied to the worm both ways:
the worm's weight, voice, breath and hops act on the bar, and the bar carries
the worm (`host.ride`) and can startle it (`host.nudge`).

| Theme | The bar is | What the worm does to it | What it does to the worm |
|---|---|---|---|
| Bookworm Studio | a gas discharge tube over a wet street | its voice is current: each syllable runs down the tube; thinking breaks the light into bands | current arcs to its feet and lifts it |
| Aurora | meltwater, freezing from the far end | weight, hops and voice make real waves; moving water sheds aurora | it rides the waves |
| Dexter's Lab | a clear beam between polarisers | its weight bends the beam and lights stress colours round its foot | it sinks and rebounds with the beam |
| Fruit Stripe | a stick of gum, bitten away to the foil | it leaves a dent that slowly recovers | it stands in the dent; a hop pulls strings that snap |
| Desolate Lab | glowing dust on a plate | its voice shakes the dust into heaps (Chladni figures) | it buzzes and jumps with the plate |
| Scriptorium | gold leaf with a growing vine | its voice is a breeze; thinking opens the flowers | the stem sways it; petals fly when it is petted |

All: green, amber, red as room runs out; a spend and a refill each have their
own scene; a finger on the bar sends something along it that reaches the worm.
What is left is drawn from the RIGHT, under the worm. In the last tenth or so
the worm is standing past the end of it.

## How it is put together

- `src/lib/bar/barFx.ts`: the interface, `WormBridge` (the worm's live state,
  no React render), delay line, particles. `src/lib/bar/<name>Bar.ts`: one lazy
  chunk per theme, 1.8–3.1 kB gzipped. `src/components/LivingBar.tsx`: canvas, loop.
- `BookWorm` gained `onFrame` and `onBeat`. Until a bar's chunk arrives, or if it
  cannot, the plain bar shows.
- Calm worm or reduced motion: a still picture. No worm on screen: the bar works alone.
- The loop stops when the worm and the bar are both still.

## Where the physics comes from

Height-field water (Müller, GDC 2008); light under water following surface
curvature; photoelastic fringes, sin²(π·delay/wavelength) per colour, with
bending plus Flamant's fan under a point load; Grabec's vibration-driven random
walk for Chladni figures, which this reduces to one dimension (that step is
ours, not published); positive-column striations. Striations in real neon move
too fast to see: here they are slowed on purpose.
Left out: WebGPU and a WebGL context (cost memory per bar for no gain at 12 px).

## A bug found on the way

If the voice stopped mid-syllable (any interruption), the worm kept its last
loudness and its loop never stopped. Fixed in `wormAnimator.setMood`.

## Looking at it

    npx vite --port 8093 --strictPort      then http://localhost:8093/#/arena-lab?bars
    node docs/living-bars/film.mjs <outdir> [themes] [--calm]     film strips, ~60 s (Q="&hours=day" for the day face)
    node docs/living-bars/speed.mjs        cost per frame at 1/6 CPU; checks it stops

Measured 2026-12-25 in headless Chromium at 1/6 CPU: 1.2–5.1 ms a frame for the
bar on a quiet machine, against 4–23 ms for the worm it stands under.

## Not seen yet

A real phone, Safari, a real voice. Motion was judged from film strips.
