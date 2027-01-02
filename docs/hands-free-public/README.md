# Hands-free around other people

**Status (2027-01-02):** built, needs the next APK (4.10.0). The page's side is
tested with a pretend app. The Kotlin was type-checked against Android's
classes, not built into an APK or run. **Never tried on a real phone, with real
earbuds or in a real café.**

## What it does

In Settings → Voice, in the Android app:

- **Only answer my voice.** Read four sentences once. From then on hands-free
  leaves other people out. When somebody close by is left out, a line shows
  what was heard with **It was me**, which sends the words and teaches it a little.
- **Pause when I talk to someone.** Someone close by and you, answering each
  other four turns in a row with no long gaps, is a conversation that isn't with
  BookWorm. It stops talking, drops what it was working on and waits. Say
  "I'm back" or "okay BookWorm", or tap **Carry on**. Voices from across the
  room (12 dB quieter than yours) never count.
- **Earbud tap pauses.** One tap pauses, the next carries on, a half-said reply
  included. While hands-free is on, the tap goes to BookWorm and not to your
  music; afterwards it is the music's again.

"Stop hands-free" is obeyed whoever says it. A paused session ends itself after
30 minutes. Dictation takes every word, as before. The wake phrase still answers
anyone: it is too short to tell a voice by.

The phone's own free voice also gets better where it can: the app now picks the
highest-rated voice already installed for its language (`PhoneTts.kt`).

## How

| Where | What |
|---|---|
| `VoicePrint.kt` | The taught voice, and a score for every turn |
| `EarbudTap.kt` | A media session while hands-free is on |
| `src/lib/whoSpoke.ts` | Every decision: whose voice, near or far, conversation or not |
| `src/hooks/useHandsFree.ts` | `pause`, `resume`, `itWasMe` |
| `src/components/OnlyMeRows.tsx`, `HandsFreeNote.tsx` | Settings, and the line on screen |

The app only measures. The rules are on the page, so they can be tuned without a
new APK. Older apps send no scores, and nothing changes for them.

**Privacy.** The voice is kept in a file on the phone that Android does not back
up. It is never sent anywhere, and **Forget** deletes it. Other people's words
are turned into text on the phone, like every turn, and dropped there.

## How well it tells voices apart

Measured on a computer with the same model the app uses (3D-Speaker CAM++,
Apache 2.0, 28 MB, so the APK grows by about that much). Only 5 people, 20 short
recordings (k2-fsa's sample set), two recordings each to learn from. "Noisy" has
hiss added at 5% of the peak.

| Length of speech | You: known / not sure / left out | Others: let in / not sure / left out |
|---|---|---|
| 0.7 s | 57 / 43 / 0 % | 0 / 100 / 0 % |
| 1.2 s | 82 / 15 / 3 % | 1 / 33 / 66 % |
| 2 s | 95 / 5 / 0 % | 1 / 14 / 84 % |
| 2 s, noisy | 80 / 15 / 5 % | 1 / 11 / 88 % |
| 3 s, noisy | 91 / 9 / 0 % | 0 / 10 / 90 % |

"Not sure" counts as you, unless another voice was heard in the last 15 seconds.
So a stranger's quick "yes" can get through. This is a small sample: expect to
adjust the cut-offs in `whoIs` after a day of real use.

## Setup

1. Merge, then make the APK: push the tag `apk-v4.10.0-native`. It contains
   everything in 4.9.0, so 4.9.0 can be skipped.
2. On the phone: Settings → Voice → **Only answer my voice** → **Teach it**.

## To check on a phone

- Teach it, then have someone else talk to it. Then talk over café noise.
- Chat with someone beside you for four turns: it should pause. "I'm back".
- Earbud tap while it listens, speaks and thinks, with and without music on.
  Which app gets the tap is Android's choice, and some earbuds differ.
- Battery and speed: each turn is now read twice, once for words, once for voice.

Tests: `src/test/whoSpoke.test.ts`, `src/test/handsFreePaused.test.tsx`.
