# Modes by asking, and "When I pause" (2026-12-28)

## "It stays on patient mode"

The button changed and was saved. The **wait** did not follow it. Measured in the
real app, from the last word to the send, for "make a notebook about tree frogs"
after someone had carried on past a send a few times:

| | Quick | Normal | Patient | Patient → Quick during a pause |
|---|---|---|---|---|
| before | 2.6 s | 4.0 s | 7.0 s | 6.8 s |
| after | 1.3 s | 2.0 s | 3.5 s | 1.1 s |

Causes:

1. Hands-free learns to wait longer each time you carry on after a send (up to
   2×). Nothing reset it, so a new choice was multiplied by the old habit. With
   the extra for long messages, Quick could wait 4.2 s: longer than Patient's 3.5.
2. A pause already running kept the time it started with.
3. Chrome's tidied-up final text ("chapter two" → "chapter 2") counted as more
   speech, which restarted the wait.

Now a change forgets what was learned and re-times the pause in progress, and
each choice has its own ceiling (`STRETCH` in `src/lib/turnEnd.ts`), so for the
same words they can no longer meet. "Interrupt by talking" and "Pocket screen" had their own
copies, re-read on a tab change; all three now live in `src/lib/voicePrefs.ts` and
apply at once. In the Android app "Interrupt by talking" never worked, so its
switch now says so and is off.

The choice can also be changed from the hands-free row on every tab, in Chat's
Tools sheet, or by saying "quick mode" / "patient mode".

Not changed: the Android app's recogniser needs 0.9 s of quiet to hand over any
words, so Quick cannot go below that there.

## Asking for a mode

- **Plain requests** ("switch to hands-free mode", "hands free mode off") are
  matched as the message is sent (`src/lib/modeCommands.ts`): no model, no wait.
- **Anything looser** goes to the model, which has one tool, `change_modes`
  (`src/lib/modesTool.ts`). It replaced `end_hands_free`, so the roster did not grow.
  It covers hands-free, read aloud, Deep Research, off the record, when I pause,
  interrupt, pocket screen, both speech speeds, reply length and theme. The result
  is read back from the app after the change.
- **Left out on purpose:** lean mode and model choice (spending), keys, AI
  permissions, plan, sign-out, and the wake phrase (an Android permission).
  Deep Research is in, but only when asked for by name: it can use a dearer model.

## Starting the mic without a tap

The reply may start the mic seconds after the last tap. What I could find:

- Developers report that iPhone Safari starts recognition only from a tap
  ([1](https://github.com/devswha/ovis/pull/2370)), and that a first
  `speechSynthesis.speak()` there needs one too
  ([2](https://textintoaudio.com/browser-support)).
- Chrome plays sound once the page has had a tap
  ([Chrome](https://developer.chrome.com/blog/autoplay/)). A blocked mic answers
  `not-allowed` without asking again
  ([3](https://github.com/kccarlos/WuKongMind/pull/260)). I found no official page
  saying whether Chrome's recogniser needs a tap once the mic is allowed. This app
  already reopens it all session without one.

So nothing is assumed. `src/lib/handsFreeMic.ts` starts the recogniser and believes
its answer: "on" is only ever said after the mic really opened, it is shut again
while that is spoken, and a refusal shows "Hands-free is not on" with a **Start** button.

## Checks

`npx vite build && node docs/chat-fixes/voice.mjs` (~1.5 min; `PORT`, `OUT`, `ONLY=pause|modes`).
Real app; the mic, voice, model and database are stand-ins. Never run with a real
microphone, a real model, Safari or a phone.
