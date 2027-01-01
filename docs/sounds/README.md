# The app's sounds (2027-01-01)

Small signals, so that hands-free can be followed without looking, and
the library feels like something you touch. `src/lib/sounds.ts`; Settings →
Voice → **Sounds** turns all of them off and lets you hear each one.

| Sound | When | What it is |
| --- | --- | --- |
| open | the microphone really is open: your turn | two notes up |
| close | hands-free is off | the same two, down |
| sent | a message went | a bubble that hops up and away |
| working | no answer after 3.5 s, then less and less often | two very quiet ticks |
| kept | a note, book or file was saved; a book put on a shelf | paper and one warm note |
| trouble | the reply failed (then it is said in words) | two low knocks |
| shelf-open, shelf-close | a shelf opens or closes | open / close, with pages |
| pass | a shelf goes by | one note per place, higher to the right |

## How they are meant to stick

Plain beeps are hard to learn. In one study listeners needed 8.5 rounds to learn
abstract tones and 1.1 for sped-up speech, and the authors note that less
learning is needed when a sound is not arbitrary
([Dingler, Lindsay & Walker 2008](https://www.icad.org/Proceedings/2008/DinglerLindsay2008.pdf)).
So:

1. **One rule, used everywhere.** Opening rises and closing falls, for a shelf
   and for the microphone. Swiping the library teaches hands-free.
2. **It sounds like what it does.** Pages when a shelf opens, a landing when
   something is saved, a hop when something leaves.
3. **Struck, then left to ring.** Such tones were tied to objects faster than
   held ones ([Schutz and others, 2017](https://experts.mcmaster.ca/display/publication383634))
   and rated less annoying at no cost to noticing them
   ([Foley thesis, 2021](https://macsphere.mcmaster.ca/bitstream/11375/27023/2/Foley_Timothy_L_2021sept_M.Sc.Thesis.pdf)).
   A thesis on medical alarms found no gain in learning, only less annoyance
   ([McMaster](https://macsphere.mcmaster.ca/handle/11375/24878)).
4. **Told apart by rhythm and shape, not loudness.** Loudness is the main cause
   of annoyance; keep all in a narrow range, notes of 0.03 s or more, 0.1 s
   between two sounds ([Brewster, Wright & Edwards](https://www.dcs.gla.ac.uk/~stephen/papers/HCI95.pdf)).
5. **Few, and always the same** ([Google](https://developers.google.com/assistant/conversation-design/earcons)).
   Only the pitch drifts, by a hair.

"Unconscious" is the hope, not a finding: no study was found of interface
sounds being learned without attention. A large review found that liking grows
with repetition ([Montoya and others, 2017](https://www.pubmed.gov/28263645/)),
mostly not about sounds like these.

## They must not be taken for talking

They play while the microphone may be open, and are not registered with
`appAudio` (that would close it). So each has to get past the app's own speech
detector, which calls 8 frames in a row talking. The first drafts failed: saved
9, your turn 10, trouble 15. What fixed it:

- the overtone of a real struck bar (2.76×) and not 2×, which is what a voice has;
- nothing low and long: notes from 659 Hz up, tails of about 0.2 s;
- notes further apart where there is paper noise.

Now 5 at worst, tried at four loudnesses and eight timings; the three with
paper noise, which is random, over at least 12 renderings each.

    PY=<python with numpy, onnxruntime> docs/sounds/check.sh <silero_vad.onnx>
    node docs/shelf-gallery/drive.mjs docs/sounds/library.mjs phone,desk

**Any new or changed sound goes through `check.sh`.**

## Small print

- "Your turn" is left out in Chrome on Android, which beeps by itself.
- A replaced recogniser makes no sound; only a real change of turn does.
- With the second voice on (`docs/two-voices`) the first tick waits 5.5 s after
  it has spoken, and the mic opening between its lines makes no sound.
- Two sounds never overlap (shelves going by may); late ones are left out.
- Playing one costs 1 to 3 ms with the processor slowed 4×.

Not tried: anyone's ears, a real phone, Bluetooth earphones, Safari.
