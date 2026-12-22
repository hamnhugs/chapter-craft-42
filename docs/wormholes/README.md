# Wormholes

The worm reads your whole library, on your device. While you read one book it
comes up when another of your books answers the same question as the page you
are on, whether it agrees or disagrees. You see both passages word for word,
and can go through to the other page and back.

Built 2026-12-21. Code: `src/lib/wormholes/`, `src/components/wormholes/`,
`src/styles/wormholes.css`. Chat's tool: `search_by_meaning` in `chatTools.ts`.

## How a link is made

`dig.ts`, three short calls to the reader's background model per page:

1. **Claims.** What does this page say that someone could disagree with, and
   what would they write instead?
2. **Search.** Both sentences and the page's own words, over every passage of
   every other book, on the device. The page's own words matter: Schopenhauer
   quoting Epictetus ranks 1st for Epictetus's sentence, 6th to 33rd for
   rewordings of it. Comparing the whole page finds similar style, not ideas.
3. **Match.** Which found passages answer the same yes/no question?
4. **Check, in code.** Both quotes must be in the books, word for word.
5. **Blind check.** Each passage alone, shuffled, with no hint that it is half
   of a pair: yes, no or silent, with the words that say so. Each question is
   also asked turned round, as an item of its own; an answer that doesn't turn
   round with it doesn't count. Code compares: different answers are a clash,
   the same is an echo. No model is ever asked "do these contradict?".

The card shows the question, the two answers and the two quotes. It gives no
opinion about them; "Ask Chat" is there for that.

## Manners

Off until the reader says yes, per device. A page is looked at after 9 seconds
on it, 60 pages a day at most. A nudge at most every 3 pages; "Not a real link"
doubles the gap, opening one halves it. A find that gets no nudge still shows
as a number on the worm. (`manners.ts`)

## What leaves the device

Reading and search: nothing. Checking a page: that page and up to 16 passages
go to the reader's own background model, as Chat does with its own calls. The
invitation card says so.

## The model

`MongoDB/mdbr-leaf-ir`, 384 numbers a passage, stored as int8. Graphics chip
(fp16, 46 MB) when there is one and it passes a self-check, else processor (q8,
23 MB). Measured in Chromium on a laptop (Radeon RDNA 1), long passages: 71 a
second against 8. The two agree to about 0.01 in score.

20 modern paraphrases, find the right passage among ~4,300 from 12 classics:

| model (q8) | first | top 5 | top 20 | MRR |
|---|---|---|---|---|
| **leaf-ir** | 12 | 16 | 19 | .701 |
| bge-small | 9 | 16 | 17 | .612 |
| leaf-mt | 10 | 13 | 16 | .584 |
| arctic-embed-xs | 10 | 14 | 15 | .566 |
| MiniLM-L6 | 6 | 10 | 15 | .412 |

Among 9,030 passages leaf-ir gets 8 / 13 / 16. Passages of 35, 60 and 90 words
did about equally well; 60 makes the tightest quotes for the same cost.

**The model cache.** `main.tsx` used to delete every browser cache at start-up
(old service worker clean-up), so any on-device model was downloaded again on
every visit. It now spares `transformers-cache`. First search after a reload:
20–39 s before, 0.6–0.8 s after.

## What the tests with real models showed

`qwen3:4b` and `qwen3:8b` on this machine, which are far smaller than what most
readers will have set:

- Without the turned-round question, a small model said Thoreau's "No way of
  thinking or doing, however ancient, can be trusted without proof" was a *yes*
  to "Should old beliefs be accepted without evidence?".
- Until the prompt spelled out that the opposite claim is a "no", both models
  called disagreement "silent" and clashes were lost.
- Some models answer with a bare JSON list; `readJson` takes both.

Full run, `qwen3:4b`, 19 pages (5 chosen for famous lines, 14 at random) against
12 books: 29 pairs proposed, 3 kept, all 3 right when read by hand.

- Epictetus "Men are disturbed not by things…" / Schopenhauer, who quotes him.
- Emerson "To be great is to be misunderstood" / Nietzsche "Every deep thinker
  is more afraid of being understood…".
- A clash, on a random page: Machiavelli "it was the victory that brought the
  glory, not the methods" / Montaigne "neither subdued by policy nor
  misadventure, but by dint of valour… in a fair and just war".

It is strict on purpose and misses real links (Emerson and Nietzsche on living
dangerously, for one). Three finds is a small sample, not a precision figure.

## Research this rests on

- CLASH, arXiv 2611.36774: finding contradictions across long documents needs
  the surrounding context at both the finding and the checking stage.
- Ask Less, Ask Better, arXiv 2610.24411: an interruption budget keeps most of
  the value for much less attention.
- Interruption Is Negative Help, arXiv 2612.12824.
- Epistemic Guardrails for AI reading assistants, arXiv 2604.27275: leave the
  interpretation to the reader.

## Limits

- PDF books with chapters only. A book without chapters has no stored text.
- The embedding model is trained on English.
- A big library takes a while the first time, with the app open; it carries on
  where it stopped.
- Not yet run signed in, on a real phone, or with a hosted model.

## Trying it

`#/arena-lab?wormholes` on the dev server: seven public-domain books, a set of
fixed answers in place of the background model (`&live` uses a local Ollama).
`docs/wormholes/shoot.mjs` runs the whole loop headless.
