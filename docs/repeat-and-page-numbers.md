# "Page one", and "repeat that"

**Status (2026-12-25):** tested in unit tests and headless Chromium. **Never heard with a real voice, microphone or phone.**

## Page numbers

A voice read "p. 1" as "P. One". Our own sentence splitter also cut "p." from "1". `src/lib/spokenPages.ts` now writes it out before either sees it, in Chat and in the Read tab:

| Written | Said |
|---|---|
| p. 1, P.1, pg. 1 | page 1 |
| pp. 29–31, page 29-31 | pages 29 to 31 |
| pp. 101–3 | pages 101 to 103 |
| p. xii | page 12 |

Left alone: "p53", "p. 0.05", "5 p.m.". On screen nothing changes. The Read tab's highlighting maps back through `sourceOffset`. Pages already recorded there that contain "p. N" are recorded once more.

Why not leave it to the voice: Inworld's normalisation documents numbers, dates and abbreviations, not page references, and device voices have no such step.

## Repeat

The speaker button replayed a reply before this, but it bought the audio again, and asking in words went to the model.

- "Repeat that", "say that again", "what did you say?", "repeat the last message" are matched on the device (`isRepeatRequest`), spoken in hands-free or typed in Chat. No model, no tokens. "Repeat that in Spanish" still goes to the model.
- `useReadAloud` keeps the Inworld audio of the last 6 replies, so a repeat, or the speaker button, costs nothing. A reply that was cut short pays only for the part never fetched.
- The audio is in memory: after a reload the first repeat buys the voice again, still without a model.
