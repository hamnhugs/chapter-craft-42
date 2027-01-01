# Living bubbles (2027-01-01)

Chat's bubbles perform what Bookworm says. Words move and change colour, size
and lettering. The bubble itself changes shape. Bookworm sticks a sticker on
what you said, pencils what it is thinking underneath, and sometimes opens a
little screen with a cartoon drawn for that one reply, or a cut from an old
silent film.

The idea is Weebo, the robot in *Flubber*: a second voice, in pictures, that
comments on the first.

## Who does what

The model you picked in Chat writes the answer, as before. It is not slowed
down and its words are never changed. Three more AIs work beside it:

| | does | model (OpenRouter) | took in rehearsal | cost a reply |
|---|---|---|---|---|
| Director | the bubble's shape, colour and outline, stickers, the aside, whether there is a film or an old clip | Sonnet 5.6, then Haiku 5.5 | 2 to 5 s | about $0.007 |
| Letterer | which words act and how, lettering, colour, pauses; can invent a movement | Haiku 5.5, then GPT-6 Luna | 2.5 to 7 s | about $0.0005 |
| Animator | draws the cartoon, when the Director asks for one | Sonnet 5.6, then Haiku 5.5 | 7 to 17 s | about $0.017 |

Before any of them answers, the bubble reacts to punctuation by itself. If they
fail, or there is no credit, the reply is an ordinary reply.

- They use the same key as Chat. With a Gemini key they are all Gemini 3.5 Flash
  Lite. If you chose a helper model in Settings, that one does everything.
- They are not called for free models, the free starter questions, a dimmed
  hands-free screen, or when the setting is Off.
- The AIs answer in data, never in HTML, CSS or links. They name a phrase by
  quoting it, so they cannot change what was said. Every number, colour and
  emoji is checked (`score.ts`, `flick.ts`).
- Grief, bad news and errors are kept quiet, by the prompt and again in code.

## Turning it down

Settings → Appearance → Living bubbles: **Full**, **Calm** (same looks, standing
still) or **Off** (plain bubbles, no extra calls). Or ask in Chat: "calm the
bubbles down". If the phone asks for less motion, it starts on Calm.

## Where things are

- `src/lib/expression/crew.ts` the three prompts. `askCrew.ts` models and fallbacks.
- `membrane.ts` the bubble as a ring of springs. `acts.ts` the 30 ways a word
  can move. `conductor.ts` one act at a time, or in step with the voice.
- `flick.ts`, `flickPaint.ts`, `flickPath.ts` the cartoon: format, painter, props.
- `clips.ts` and `public/clips` 24 silent moments from films of 1894 to 1907
  (sources and rights in `CLIPS.md`).
- `stickers.ts` and `public/stickers` 125 moving emoji: Animated emoji by Google
  (Noto Emoji), CC BY 4.0, modified.
- What was decided for the last 60 replies is kept on the device, per account.
  Old replies come back in their colours, standing still. Clearing the chat
  clears it.

## Looking at it

- `/#/arena-lab?bubbles` in the dev server plays ten scenes in any theme.
- `node docs/living-bubbles/film.mjs <dir> <themes> <scenes> <width>` shoots filmstrips.
- `npx vite build && node docs/living-bubbles/live.mjs <dir>` drives the real
  signed-in Chat with a scripted model: sizes, themes, a slow phone (`CPU=6`),
  failing AIs (`CREW=broken`), less motion (`CALM=1`).
- `node docs/living-bubbles/rehearse.mjs` runs the real prompts through Claude
  and keeps the answers.

## Checked

- The real chat, offline, signed in, with a scripted model: phone, half-window
  and 956x506, all with the words complete and nothing wider than the screen.
- All six themes in the lab, including a grieving message, which stays quiet.
- The prompts with real Claude models, 254 calls. All 62 cartoons drew.
- On this desktop it holds 60 pictures a second. Slowed six times, with no
  graphics card, it drops to about 10 while a reply performs, against about 28
  with the effects off.

## Not seen yet

- A real OpenRouter account: the crew's speed and cost there are estimates from
  Claude's own service.
- A real phone, Safari, or Bookworm's real voice with words acting as spoken.
