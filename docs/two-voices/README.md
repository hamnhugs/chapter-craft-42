# Two voices, and books that know what you have covered

Asked for 2027-01-01: hands-free should use two or more AIs, one working on the
request and one keeping the person company; and a book should know which parts
of it have been covered, because the old number was never right.

## The second voice

| | Main model | Second voice (`src/lib/companion.ts`) |
|---|---|---|
| Model | The chat model | Settings → Voice → *Its AI*. Automatic = the background model |
| Sees | Everything | The question, the book titles, and the steps really taken (`turnProgress.ts`) |
| Does | The answer | One short line at a time. Never an answer |

- **When.** A first line 1.6 s after a finished question, 2.2 s after most
  requests, and 4.2 s after a sentence that stops midway, which may go on.
  Then only after 9, 12, 16, 22 and 30 s of quiet. A reply that is quick
  enough is the only thing said.
- **It may not make things up.** `plainLine` refuses a line with a number or a
  name that is not in the question or the steps, or that does not say what is
  being done. A fixed line is used instead, and also when the model is slow
  (2.5 s) or fails.
- **The mic opens again between lines.** What is said then is one of four
  things: small talk (answered), a correction (starts again with both), "never
  mind" (stops), or anything else (kept, and sent after the answer). When
  unsure it is kept. Without a model everything but "never mind" is kept.
- **Free models.** With the free questions or a `:free` model chosen, only
  fixed lines are used, so it does not spend a person's few requests. Choosing
  a model for it overrides that.
- **Off.** Settings → Voice → *Talk while it works*, or ask Chat.

### Why it is built this way

- A fast talker beside a slow reasoner, with the talker forbidden to guess at
  the question: [LiveKit](https://livekit.com/blog/talker-reasoner-pattern-voice-agents).
- Waits past 4 s are what hurt, and natural spoken fillers help where sounds
  and icons do not: [arXiv 2507.22352](https://arxiv.org/html/2507.22352v1).
- Too much filler costs naturalness, in a small study (18 people), hence the
  growing gaps: [ConvFill](https://arxiv.org/html/2511.07397v3).
- Say what is being done, not the reasoning, in one varied sentence:
  [OpenAI realtime guide](https://developers.openai.com/api/docs/guides/realtime-models-prompting).

## What a book has covered (`src/lib/coverage/`)

**What was wrong.** "Read" was the last page shown divided by the page count,
so opening page 200 counted 200 pages. Time went to the page being opened, not
the one being left. Talking about a page never counted at all.

**Now** every page has its own evidence:

| Layer | When |
|---|---|
| read | On screen long enough for its words: words ÷ 500 a minute, 5 to 90 s, added up over visits |
| heard | 80% of its words were read aloud |
| told | The person said so, in Chat or with the buttons |
| before | A guess for books read before this existed, from the time spent. Labelled as a guess |
| talked | A reply drew on it. Shown striped, never counted as read |

- 500 a minute is about twice the average (238, non-fiction,
  [Brysbaert 2019](https://www.gwern.net/doc/psychology/linguistics/2019-brysbaert.pdf)),
  so a fast reader still counts and leafing does not. The 5 and 90 s limits:
  5 s is KOReader's shortest page, 90 s its longest
  ([statistics plugin](https://github.com/koreader/koreader/wiki/Statistics-plugin)).
- **talked** does not ask the model. Each sentence of the reply must share
  enough rarer words with one passage the model was given for that reply, and
  beat the next best. Word matching alone picks the wrong one of several similar
  passages about a quarter of the time
  ([arXiv 2606.23915](https://arxiv.org/html/2606.23915v2)), so a close call is
  dropped. It misses some pages rather than inventing them. In hands-free a
  page counts only once that part of the reply was heard.
- Each device keeps its own row, and rows add up. "I haven't read that" beats
  older evidence on every device.
- Chat is told the record of the loaded books with each message, and can show
  or correct it with `book_coverage`.

The account copy needs `supabase/migrations/20270101120000_book_coverage.sql`.
Until it is applied the record stays on the device.

## Checks

    npx vite build --outDir <dir> && node docs/two-voices/check.mjs <dir> [shots]

The real app, offline, with a scripted model and microphone, about 30 s.
Tests: `companion`, `coverage`, `handsFreeCompany`.

## Never tried

A hosted model as the second voice, a real microphone, a real phone, a real
account. By hand on the phone:

1. Ask something that needs the book. A short line within about 2 s, then the answer.
2. While it works say "never mind". It stops.
3. While it works ask something else. It says it is next, then answers it.
4. Without earphones: it does not answer its own voice.
5. Read two pages properly and leaf past ten. Library → the book → Info shows two more.
