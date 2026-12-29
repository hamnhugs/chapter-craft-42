# Phone programs

Say what you want once. It is saved as it is made, and you run it by name.

> "Make a program called Chill that searches YouTube for lofi beats, waits 30 minutes, then turns the volume down to 10%."
> "Run Chill."

Asked for on 2026-12-28: "will I be able to create complex programs?", after Chat
refused "create a program to pulse the flashlight 3 times". YouTube control and
screenshots came with it, by themselves too: "search YouTube for…", "pause YouTube",
"next video", "take a screenshot".

## What a program can do

One step per line. This is the whole language; a line that is not one of these is an
error, never a guess (`src/lib/phone/programScript.ts`).

| Line | |
| --- | --- |
| `youtube lofi beats` | opens YouTube on that search |
| `youtube https://youtu.be/…` | plays that video |
| `screenshot` | saves the screen to the gallery, in Pictures/Bookworm |
| `open Spotify`, `directions to the Bellagio`, `music Miles Davis` | |
| `play` `pause` `next` `previous` | whatever is playing, YouTube too |
| `volume 20%`, `volume up`, `flashlight on` | |
| `timer 30 minutes`, `alarm 07:30 weekdays`, `show alarms` | in the clock app |
| `say Time to switch` | aloud |
| `wait 30 seconds` | up to 6 hours in one run |
| `repeat 3 times` | the lines indented under it |
| `if battery below 20` … `otherwise` | also charging, playing, before/after a time, days |

It **cannot** call, text, add to the calendar, tap inside other apps, or read the
screen or messages. A YouTube search leaves the picking to you; a link plays by itself. YouTube ignores
Android's rewind and fast-forward keys (tried on a Galaxy A16), so those are not offered.

## Who decides what

- **Chat writes and saves.** The card is worked out from the program's own data, not
  written by the model, so what it shows is what runs. Saving runs nothing: it runs when
  you tap or ask for it by name. "Undo", straight after, brings back what was there.
- **One that posts, deletes or sends waits for "save it".** Saving such a step is what
  lets it stop asking each time (`keepNow`).
- **Asking has to be yours.** A program is made, run or deleted only if your own words
  asked (`executePhoneProgramTool`). A book page giving orders gets nothing.
- **Data, not code.** There is nothing in it that could do something not in the table.
  Limits: 60 steps, 3 levels, 50 repeats, 500 actions, 6 hours.
- **The light never blinks faster than twice a second**, whatever the program says: a
  fast strobe can harm people with photosensitive epilepsy. Stop puts it out.
- **"I made it" is checked.** If the reply says so and nothing was made, the sentence is
  taken out and the model is made to do it (`claimCheck.ts`).
- **Counting is checked.** Say "3 times" and nothing in it happens 3 times: it goes
  back to the model once.

## Where it lives

On this phone, in the app's own storage. Not in the account, so not on another device;
clearing the app's data removes them. Settings → Voice → Phone programs lists them.

A program is run by the page. `program-state` keeps the page running behind other apps
and with the screen off, without the microphone (`ProgramService.kt`), with Stop on the
notification. The messages: [CONTRACT.md](CONTRACT.md).

## Lines, not JSON

The first version had the model write nested JSON. The small model used for testing
(Qwen3 4B, on a laptop) left every `repeat` empty: 4 of 10 requests came out right. As
indented lines, with the same model: 9 of 10. `model-eval.test.ts` is that test.

## Trying it

- `npx vitest run src/test/phonePrograms.test.ts`
- `npx vitest run --config docs/phone-programs/eval.config.ts` (needs Ollama)
- `node docs/phone-control/e2e.mjs desk program youtube`, with `server.mjs` running
- Cards: `#/arena-lab?programs` on the dev server

## Checked on a real phone (Galaxy A16, Android 16, 2026-12-28)

- A program written by the small model, saved, run by name: YouTube search in front,
  12 seconds, a screenshot of it in the gallery. Bookworm stayed behind YouTube.
- A video by its link plays, and pauses on cue. One already open and paused stayed
  paused, so the app now presses play after 4 seconds if nothing is playing.
- Pause, play and next obey in YouTube. Rewind and fast-forward did nothing: removed.
- "Add to Home screen?" is asked by Samsung with the program's name (then cancelled).
- 75 seconds of waits with the screen off, on time; spoken lines after 70 seconds.
  The first try hung: Chromium freezes a hidden page after a minute. See CONTRACT.md.
- 4.4.0 over 4.3.0: opens, still signed in.

## Not checked

- Chat's hosted models (only the small local one), and the commands by a real voice.
- A program longer than two minutes on the phone; the 6-hour limit.
- Tapping a real icon (its message was sent by hand); Stop on the notification on the
  Samsung (it worked on the emulator).
- Whether a long quiet stretch of ordinary hands-free, or a step-by-step guide with a
  step over a minute, also freezes with the screen off. The same cause could apply.
