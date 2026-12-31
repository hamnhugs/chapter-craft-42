# Hands-free on every tab, and knowing when you're done

**Status (2026-12-25):** built and tested in headless Chromium with a scripted voice. **Never run with a real microphone, a real phone or a real model.**

## The bug

"It created a notebook, opened it, and hands-free was disabled." The session lived in `ChatPanel`, which is mounted only while Chat is on screen. Opening the notebook unmounted it, and the cleanup closed the mic.

## What it does now

- **The conversation runs on every tab.** `VoiceProvider` (`src/context/VoiceContext.tsx`) owns read-aloud and hands-free, above the tabs.
- **A strip shows it** (`HandsFreeStrip`): what is heard, a way back to Chat, and Stop. The full-screen reader starts below it, so an open mic is never hidden.
- **Moving by voice** (`src/lib/voiceNav.ts`), matched on the device, no model: "switch back to the chat tab", "open my library", "go back", "scroll down", and in the reader "next page", "go to page 42". Anything else goes to the model, which has `open_view` and is now told that the conversation continues on every tab.
- **The mic waits for the app's own sound** (`src/lib/appAudio.ts`): a book read aloud, a video, a voice sample.
- **Pocket screen** comes down after 60 s on other tabs (12 s on Chat), because someone asked to see them.
- Outside hands-free nothing changed: leaving Chat still stops a reply being read aloud.

## Is the speaker finished?

Before: whatever the browser had when it closed the recogniser was sent, and it closes on a pause. Now `turnListener.ts` keeps the words across recognisers and `turnEnd.ts` picks the wait from the words. Any new word restarts it.

| Setting (Settings → Voice → When I pause) | Sounds finished | Could be either | Mid-sentence |
|---|---|---|---|
| Quick | 0.9 s | 1.3 s | 2.5 s |
| **Normal** | 1.5 s | 2.0 s | 4.0 s |
| Patient | 2.5 s | 3.5 s | 6.0 s |

Commands wait 0.7 s. "Hold on" and "let me think" count as mid-sentence. "Um" alone is never sent.

### Measured

LiveKit's [eot-bench](https://github.com/livekit/eot-bench) English data (CC-BY 4.0): 1,755 real mid-thought pauses and 1,738 finished turns, all pauses of 0.3 s or more. Share of thinking pauses that would have been cut off, on words without punctuation:

| | general | accented | short replies |
|---|---|---|---|
| Flat 1.0 s timer | 14.5% | 13.4% | 19.4% |
| Flat 2.0 s timer | 3.7% | 2.2% | 4.6% |
| **Normal** | **2.6%** | **1.8%** | **4.2%** |
| Patient | 0.2% | 0.4% | 1.0% |
| Smart Turn v3.2 at 0.3 s, p > 0.5 | 24.5% | 33.1% | 50.4% |
| Smart Turn v3.2 at 0.3 s, p > 0.95 | 8.0% | 12.5% | 19.2% |

- Normal waits 1.7–1.9 s on average at the end of a turn, so it beats a flat 2 s timer on both counts.
- The rules were adjusted while looking at this data, so expect real use to be a little worse.
- The timings assume the wait starts when the voice stops. In Chrome it starts at the last recognised word, a little later, which only adds patience.

### Turned down

- **An audio end-of-turn model** (Pipecat Smart Turn v3.2, open licence, runs in a browser). It answers sooner, but the complaint was being cut off and it adds cuts (table above). [Speko's test](https://benchmarks.speko.ai/blog/turn-taking-for-voice-agents/) has it at 1% on the model's own kind of data; eot-bench agrees with our result. It would also need a second mic stream, which on Android Chrome is reported to starve speech recognition.
- **LiveKit v1.1** leads eot-bench but is a cloud service; the open mini version cuts off 25.6% at 0.3 s.
- **Hosted turn-taking** (OpenAI Realtime, Deepgram Flux): replaces the whole speech path and bills per minute.

Re-run: `score.py <dir with the parquet files and the onnx>` writes `pauses.json`, then `node eval.mjs $PWD/src/lib/turnEnd.ts pauses.json`.

## Engine notes

- **Desktop Chrome:** one `continuous` recogniser per turn.
- **Android Chrome:** closes when it likes and re-sends the phrase so far as new results; `foldTranscript` removes repeats. It still stops when the screen is off (see `docs/native-hands-free`).
- **The Android app:** reports whole stretches ~0.9 s after the voice stops; that is subtracted. It now also sends `speech-end`, so a cough is not taken for endless speech. App versions without it recover after 12 s.

## Check

- `src/test/handsFreeAcrossTabs.test.tsx` replays the bug; also `turnListener`, `turnEnd`, `voiceNav`.
- `OUT=dir node docs/hands-free-everywhere/drive.mjs` drives the real shell at three sizes.
- By hand: [ ] ask for a notebook and keep talking there [ ] breathe mid-sentence [ ] "switch back to the chat tab" [ ] Listen on the Read tab while hands-free is on [ ] Android Chrome: no doubled words
