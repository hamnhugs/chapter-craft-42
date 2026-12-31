# Automatic saves that work, and one answer per reply

2026-12-25

## What was wrong

1. **Automatic saves were refused.** Since 2026-12-21 `create_memory_entry`
   refused unless the message itself contained words like "save". A saved
   prompt saying "save automatically" was overruled, so it worked only on some
   messages. The refusal was hidden under Details.
2. **The same answer twice.** The model wrote its answer, called the save
   tool, and the loop asked it for more. The refusal even said "Answer the
   question", so it did, in other words.
3. **Reasoning was dropped between tool rounds.** Gemini 3 and later reject a
   tool result whose call lost its thought signature (a 400, which replaced the
   whole reply with an error). OpenRouter says to return `reasoning_details`
   unmodified.
4. "Make a notebook and list X in it" has no save word, so its notes were
   refused too.

## What it does now

- `saveIntent.ts` `savesAutomatically(prompt, userMessages)`: a standing
  instruction in the saved prompt, or in the last 40 user messages, allows
  saving. The latest message wins ("stop saving notes automatically").
  "Don't save this" beats it for one message. With no standing instruction a
  plain question still saves nothing.
- `replyOnce.ts`: when the answer is on screen, the user's message didn't ask
  for a save, and the round only filed notes successfully, the turn ends.
  Otherwise the tool result says the answer is already on screen.
- The system prompt says: tools first, answer once.
- Gemini tool calls keep every extra field; OpenRouter `reasoning_details`
  are rejoined and sent back.

## Limits

- An answer is 160+ characters that don't end by announcing more. When the
  turn does continue, not repeating is an instruction, and a weak model can
  ignore it.
- NVIDIA models: reasoning is still not sent back (no confirmed rule found).
- The standing instruction is recognised by English wording.
- For a recording where plain questions must not save, pick a prompt without
  the auto-save rule, or say "don't save this".

## Sources (read 2026-12-25)

- https://aistudio.google.com/docs/thought-signatures?generate-content=true
- https://openrouter.ai/docs/guides/best-practices/reasoning-tokens
- https://platform.claude.com/docs/en/build-with-claude/thinking/reference/tool-use
- https://github.com/kirodotdev/KiroCrew/issues/55084 (same repeat bug)
- https://github.com/Anrahya/Renoa/pull/304 (same bug with a memory tool)

Tests: `src/test/autosaveNoRepeat.test.ts`. Not checked: signed in with a real
model, or on a phone.
