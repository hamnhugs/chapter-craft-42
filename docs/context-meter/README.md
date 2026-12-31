# The bar the worm sits on, and hands-free that lets you finish

**Status (2026-12-25):** built and tested in headless Chromium with a scripted voice and made-up data. **Never run with a real microphone, phone or model.**

## Was the long chat cutting people off?

The report: "it is not allowing me to finish my sentence in hands-free; I wonder if it's because the conversation is massive now."

**No.** `long-chat.mjs` opens the real app, slows the CPU and talks from a Worker. The version that was live kept the whole sentence every time, though long chats made the page heavy:

| Chat | CPU | Sentence | Page stuck, of 13.2 s (before) | After |
|---|---|---|---|---|
| 10 messages | 1/6 | kept | 0.1 s | |
| 200 | 1/6 | kept | 0.5 s | |
| 200 | 1/20 | kept | 9.6 s | |
| 1,000 | 1/6 | kept | 8.7 s | **0.1 s** |

(The two stress rows of the before column ran side by side.) Nor does a long chat fill the model: it gets the newest 20 or so messages and a summary of the rest.

**Long sentences are.** On the 1,755 recorded thinking pauses in `docs/hands-free-everywhere`, 2.7% were taken for the end. Someone who pauses a dozen times in one message is cut off about one time in four (1 − 0.973¹², if pauses are independent). Then the mic closed and the rest was lost.

## What changed in hands-free

- **Sending is not deaf** (`useHandsFree`, `turnListener`). The mic stays open for 4 s after a send. More words: the turn is stopped, its message removed from the chat and the account (`takeBackTurn`), and the whole thing sent again. If the turn had already run a tool, it stays and only the rest is sent.
- **It learns.** Each time that happens, waits are 1.3 times longer for the rest of the session, up to double.
- **Patience grows** from 8 words to 1.6 times at 32 (`turnWaitMs`). Pauses taken for the end, messages of 20 to 39 words: 2.4% → 0.8%; 40 or more: 3.2% → 1.3%. They wait about 1 s longer at the end. Up to 7 words nothing changes.
- **Gaps nobody could fill:** a recogniser reopened mid-turn gets 1 s (2.5 s once it hears a voice), and a timer that fires late lets queued words in first.
- **Message rows** redraw only when their own data changes (`MessageRow` in ChatPanel). What a row reads must be in its `deps`.

A turn can now also be stopped while notes and books are still being looked up.

## The bar

`ContextMeter.tsx`, `lib/contextMeter.ts`, `lib/chatStats.ts`. Tap it for the parts.

- **Room left** = the last request's input tokens, as the provider counted them, against the model's context window. Without a count it is estimated at 4 characters a token and says "about". The parts are shares by length.
- **Colours** change at 60% and 85% used. That is a choice: [Chroma's test of 18 models](https://www.trychroma.com/research/context-rot) found answers get worse as input grows, and gives no threshold.
- **Sent** counts your messages since the chat was last cleared, from the account, not just the loaded ones.
- **Time** adds up gaps of 10 minutes or less between messages. Nights do not count.

## Check

- `npx vite build`, then `node docs/context-meter/shoot.mjs <dir>` (six themes, ~20 s) and `node docs/context-meter/long-chat.mjs 1000 6`.
- By hand: [ ] pause mid-sentence for 3 s, carry on, see one whole message [ ] ask for a note, carry on talking, see it saved once [ ] the count matches after a reload
