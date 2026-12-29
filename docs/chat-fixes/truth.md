# Chat only says "saved" when it is saved

Report (2026-12-28): "sometimes the ai claims to have placed something into the workspace when it in fact did not".

## Causes

**The app told the model "ok" too early**
- `save_file` answered `ok: true` once the file was in memory. The account write ran afterwards and its error went to `console.debug`.
- `create_artifact` answered `ok: true`, but the drawing was filed only when the whole reply ended. Stopping the reply, or an error in a later step, lost it.
- A live update for a large file can arrive without its text. That was read as `""` and emptied the file on screen and in the local cache.
- Reading the local cache at start-up replaced the list, dropping a file made in that moment.

**The model said it without doing it**
- A reply that says "I've put it in your Workspace" with no tool call looks like any other reply. Nothing compared the words with the tools that ran.

## Now

- `src/lib/workspaceSave.ts`: tools wait for the real outcome: account, this device only, or nowhere. "Nowhere" is a failure. The result names the notebook the file is under.
- Drawings are filed as soon as their tool has run.
- A saved file gets a card under the reply that opens it (`FiledItemCard`).
- `src/lib/claimCheck.ts`: at the end of a turn, sentences that report a finished save are checked against the turn's tool events. An unbacked one is removed, and the model gets one extra request with the save tool forced. If its provider refuses a forced tool, it is asked once more in words. The app then writes the outcome itself: `Saved: "…" is in your Workspace.` or `That did not get saved to your Workspace. Ask me to save it and I'll try again.`
- Notes are checked too, but are only written when the person asked or has a standing auto-save rule (`saveIntent.ts`). Otherwise the sentence is just corrected.
- Hands-free speaks the finished text, so it speaks the corrected one.

## Limits

- English only. It is tuned to miss a claim rather than accuse a true one.
- If one of several files was saved, "I saved all three" is not caught.
- While streaming, the false sentence can be on screen for a moment before it is removed.
- No correction request after the fourth tool round; the sentence is corrected instead.

## Research (2026-12-28)

- The agent's own report is not evidence; check it outside the model: [completion guard](https://gist.github.com/Julientalbot/64ecdb8c545b441ec685ced69cdc5910), [verified tool calls](https://huggingface.co/papers/2608.02645.md).
- [Current Claude models answer a forced tool choice with a 400](https://platform.claude.com/docs/en/agents-and-tools/tool-use/implement-tool-use), so they get the written instruction only.
- [OpenRouter documents](https://openrouter.ai/docs/guides/features/tool-calling-best-practices) forcing a named function. [NVIDIA NIM](https://docs.nvidia.com/nim/large-language-models/1.15.0/function-calling.html) documents it too, but support varies by model. The page on Gemini's OpenAI-style endpoint shows only `auto`. Hence the fallback.

## Check

`npx vitest run src/test/claimCheck.test.ts src/test/workspaceSave.test.ts`
`npx vite build && node docs/chat-fixes/truth.mjs [screenshot dir]`: the real app with a scripted model that lies. On the build before this change the four save cases it had then all failed.
