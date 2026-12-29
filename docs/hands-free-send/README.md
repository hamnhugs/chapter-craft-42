# Hands-free: messages that did not send

**Status (2026-12-28):** built and tested with a scripted microphone, voice, model and database. **Never run with a real microphone, phone or model.** The report was "sometimes the messages do not send", with no device named, so these are the ways the code could lose one. Which of them was hit is not known. The log (below) is there to tell next time.

## What lost messages, and what happens now

| Cause | Before | Now |
|---|---|---|
| Talking while it thinks | Mic closed 4 s after a send; the rest was not heard | Mic stays open; the words are the next message, sent after the reply |
| The reply starts while you are talking | Your words were cut off | It waits for you to finish (10 s at most) |
| Page hidden, or a sound starts, before your pause is over | Words dropped | A whole question is sent; half a sentence waits and joins what you say next |
| Hands-free switched off before the pause is over | Words dropped | Shown with a **Send** button |
| The browser refuses to start the recogniser | "Listening" for good, hearing nothing | Tried again |
| The recogniser goes silent without closing | Same | Replaced after 45 s without any sign of life |
| On-device recognition says it is ready, then fails | Failed again on every try | Falls back to the usual one |
| Looking up notes fails or hangs | Chat stayed "loading": hands-free waited for good, typed sends were refused | 30 s limit in voice (60 s typed), then it says so |
| The model never answers, or the connection drops | "Thinking" for good, or an error | Sent once more if nothing had come back, then it says so |
| Embedding or batch model, or no key for the model | Silence | The reason is spoken |
| A room that is never quiet | Never sent | **Send now**, in the strip and in Chat |

## Choices

- **One retry, only before the first event.** No tool can have run by then. A stalled request may still be billed by the provider, so a retry can cost twice.
- **Stall limits:** 60 s of no events in voice, 5 min typed or in Deep Research, where some models think unseen. Events are counted, not bytes: OpenRouter's keep-alive comments make a stuck request look alive.
- **No limit on how long one may talk.** LiveKit offers one, off by default. Here it would cut off dictation.
- **Not used:** `start(audioTrack)`, which would allow recording across recogniser gaps. A second mic capture on Android is reported to leave one side silent.

## Research (read 2026-12-28)

Most of this is developers' field reports, not official documentation.

- [Edgewise #7](https://github.com/craigraphics/edgewise/pull/7): on Android, `start()` inside `onend` throws or closes at once, and a failed start leaves "Listening" up. Fix: space the restarts, account for every start.
- [Kavora #212](https://github.com/areebausaf742-design/kavora-/pull/212): a watchdog for silent sessions; `language-not-supported` looped.
- [Socrates #715](https://github.com/ntnu-swe-2026-team4/socrates-classroom/pull/715): a recogniser that never fires `onend` needs a watchdog. Its author could not reproduce one.
- [Web Speech API draft](https://webaudio.github.io/web-speech-api/).
- [LiveKit turns](https://docs.livekit.io/agents/logic/turns/): the turn limit. Its docs do not say what happens to speech while an agent thinks.
- [Pipecat #4848](https://github.com/pipecat-ai/pipecat/issues/4848), [LiveKit #9618](https://github.com/livekit/agents/pull/9618): the big voice frameworks lose words at turn edges too.
- [Keep-alives and timeouts](https://dev.to/acemeridian/openai-timeout60-never-fired-on-a-stream-with-keep-alives-10o7), [Warden #585](https://github.com/getsentry/warden/pull/585) (closed, not merged): time the gap between parsed events.

## If it happens again

Settings → Voice → **Hands-free log** → Copy. It lists when the mic closed, stalled or a reply failed. It has no spoken words, only how many, and stays on the device.

## Check

- `src/test/handsFreeNothingLost.test.tsx` (all ten failed on the version before), `turnListener`, `steadyStream`.
- `npx vite build && ONLY=send node docs/chat-fixes/voice.mjs` (~30 s).
- By hand: [ ] ask something slow, add a second question while it thinks [ ] lock the phone right after a question [ ] switch wifi off just after a send [ ] Android Chrome: any extra beeps while it thinks
