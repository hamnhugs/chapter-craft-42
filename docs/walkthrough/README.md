# The walkthrough

What a new reader meets first: wake Bookworm up, pick a brain, pick a book,
ask a question. Rebuilt 2026-12-25, together with removing the built-in chat
model.

## Two versions

The first screen asks how to start (`SETUP.start`, `asksPath` in `setupNav.ts`):

- **Simple**: no key, no company, no model name. The house answers
  (`lib/starter.ts`), so it goes straight to the book and then a question.
  Settings leaves out everything about keys and models (`lib/simpleMode.ts`).
- **Advanced**: sign in or paste a key, pick a brain, then the book. Every
  setting shows.

It is asked only of someone with nothing that answers yet. People who already
use the app, or who came to add a key, never see it. Settings → Account →
Setup helper brings it back, and Advanced settings there is the same switch.

- `src/components/SetupWizard.tsx` the screens
- `src/lib/setupCopy.ts` every word in it, the sample story, the reading-level measure
- `src/lib/brain.ts` the three choices, and proving one works
- `src/lib/setupNav.ts` which step is next; the first book; the waiting questions
- `src/components/onboarding/StarterQuestions.tsx` the questions in Chat
- `src/lib/plainChapters.ts` text for the first book on a free account
- `docs/walkthrough/walk.mjs` the whole thing in a real browser

## What was wrong

| Before | Now |
|---|---|
| 252 words and 18 controls over three screens (measured from the page) | One idea and one or a few big buttons a screen |
| "OpenRouter", "spending limit", "key", "models" on the second screen | None of those words; a test keeps them out |
| Next, Back, Skip, Close on every screen | No Next. It sees what is done and moves on |
| The model was never mentioned except in a closed "optional" box, and the one picked for everybody had been switched off: a new account's first question failed | Three plain choices from today's list. The pick says hello before it is saved |
| Ended on "Add my first book", which dropped people in the Library | Ends in Chat with a question to tap, and an answer |
| A free account's own book had no text Chat could read (chapter detection is a Pro feature) | The first book is saved in plain blocks of 20 pages (up to 300) |
| No book to hand meant an empty app | A tiny story, ready in one tap |
| A phone that reloaded the tab behind the sign-in window lost the walkthrough | It picks up at the step that is left |
| Reading was the only way through | "Read to me" speaks each screen with the device's own voice |

Taps for the shortest path, not counting OpenRouter's own page: wake, brain,
story, question. Four.

## No default model

`selectedModel` is `""` until somebody chooses. `chosenModel()` in
`useChatSettings.ts` also reads the two old defaults
(`google/gemini-2.5-flash`, `google/gemini-2.5-pro`) as not chosen: OpenRouter
has switched both off, and they are still the database columns' defaults, so
they say nothing about what a person wanted. Deep Research follows the chat
model unless it has its own.

With none chosen: the chip in Chat says "Choose a model", sending opens the
walkthrough at the missing step and puts the message back in the box, and
background jobs say to choose a model instead of sending an empty one. People
who already use the app are not walked through; they are asked when it matters.

Background jobs (summaries, reading figures) still have a cheap model of their
own for the provider the chat model is on. Those can be changed in Settings.

## The three choices

From OpenRouter's live weekly ranking, never from a list in the code:

- **Free**: the smartest free one that can use tools. Free hosts are often
  busy, so up to three are tried, then OpenRouter's own any-free router.
- **Best deal**: the smartest well-used one under $0.004 for a long question.
- **Smartest**: the highest score among the 60 most used.

Prices are said as questions to the dollar, for a long Chat turn (12,000
tokens in, 500 out). "Good first pick" points at Free until the account has
money, then at Best deal. It is a pointer: nothing is selected. A paid pick on
an empty account asks for the money first and watches the balance, so there is
no "I have paid" button.

## What the research said

| Finding | Source | What it changed |
|---|---|---|
| People who skipped a tutorial did as well as people who read it (94% and 91%), and found the task easier | [NN/g](https://www.nngroup.com/articles/mobile-tutorials/), [NN/g](https://www.nngroup.com/articles/mobile-app-onboarding/) | It does things; it explains nothing |
| One question to a page is easier for people with low confidence, works better on phones, and handles errors and branches more easily. From GDS's own testing, not a published trial | [GDS, one thing per page](https://designnotes.blog.gov.uk/2015/07/03/one-thing-per-page/), [form structure](https://www.gov.uk/service-manual/design/form-structure) | One thing per screen |
| Accordion forms, where parts appear and vanish, unsettle people | [GDS user research](https://userresearch.blog.gov.uk/2015/08/13/no-more-accordions-how-to-choose-a-form-structure/) | Only one fold, "Other ways", for people who already have a key |
| Readers with limited literacy skip walls of words; write for grades 6 to 8 or lower | [health.gov](https://odphp.health.gov/healthliteracyonline/2016/what-we-know/full/), [California](https://hub.innovation.ca.gov/content-design/principles/write-in-plain-language), [Australia](https://www.stylemanual.gov.au/node/62) | Third grade or below, tested; at most 12 words to a sentence |
| Make each step clear, and don't rely on memory | [W3C, Making Content Usable](https://www.w3.org/TR/coga-usable/) (pattern titles only; its body text was not read) | Numbered steps stay up while the sign-in window is open |
| "Too many choices" averages out to no effect over 50 experiments; it shows up when options are complex and the task is hard | [Scheibehenne 2010](https://scheibehenne.com/ScheibehenneGreifenederTodd2010.pdf), [Chernev 2015](https://chernev.com/wp-content/uploads/2017/02/ChoiceOverload_JCP_2015.pdf) | 490 models to someone who has never met one is that case. Three, with "See them all" |
| Get to something useful within about a minute. Vendor advice, not studies | [ProductLed](https://productled.com/blog/ai-onboarding), [Userpilot](https://userpilot.com/blog/user-onboarding/) | The end is an answer, not a checklist |
| Free models change often, and allow 50 requests a day until $10 has been bought | [klymentiev](https://klymentiev.com/blog/openrouter-free-tier), [byoklist](https://byoklist.com/guides/openrouter-free-models) | Read live, tried before kept, "Has a daily limit" |

## Checking it

    npx vite build && node docs/walkthrough/walk.mjs

Signs a made-up account in, with every request answered in the script: six
themes, four window sizes (956×506, 476×506, 390×800, 320×568), tap targets,
contrast, overflow; a busy free model; an old account with the dead default;
a sign-in that is refused; paying half way; a reload half way; a real PDF on a
free account; closing it while the book is still going in.

![Six themes, choosing a brain](shots/2-brain-wide.webp)

Not checked: a real OpenRouter sign-up, a real model's hello, a real voice, a
real phone.
