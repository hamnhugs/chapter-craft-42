# Vercel AI Gateway

A second way to pay for Chat, next to OpenRouter: the reader's own Vercel key, with money added from $1. Built 2027-01-01.

## Where things are

| What | Where |
|---|---|
| Talking to it | `src/lib/providers/vercelAdapter.ts` |
| Its model list and prices | `src/lib/vercelCatalog.ts` |
| Is this key good, and what is left | `src/lib/vercelAccount.ts` |
| Same model in both shops, and what money buys | `src/lib/shops.ts` |
| The book of replies | `src/components/model-picker/DollarBook.tsx`, `PageBlock.tsx` |
| Pasting a key | `src/components/model-picker/ConnectVercel.tsx` |

Ids are stored as `vercel:maker/model`. Vercel's own ids look exactly like OpenRouter's, so a bare one would be billed to the wrong account.

## Is it cheaper?

Not by itself. On 2027-01-01, of 177 models sold in both shops, 127 cost the same per word, 44 cost more on Vercel and 6 cost less. What differs for everyone is the top-up: OpenRouter keeps 5.5% of a card payment (at least $0.80) and sells from $5; Vercel sells from $1 and adds no fee of its own, though it may pass on a card processing fee it doesn't publish. So the picker compares the two for each model, from both live lists, and says so when OpenRouter wins. The fee rule is `OPENROUTER_FEE` in `shops.ts`: check it if either shop changes its pricing page.

Vercel gives $5 of free credit a month for some models once a card is on file. Buying any credit ends that for good.

## Traps

- **A wrong key looks like no internet.** Chat's 401 has no CORS header, so the browser only says "failed to fetch". `/v1/credits` does answer properly, so the adapter asks it after any such failure.
- **Only some headers pass its preflight.** A new header can kill every request. A test holds the list.
- **Batch models end in `-batch`**, not `:batch`, and are listed at half price like any other. They are dropped from the list and refused in Chat.
- **The cost** may be in `usage.cost` or the last delta's `provider_metadata.gateway.cost`. With neither, it is worked out from the price list; with no price, it stays unknown, never $0.
- **The key's column** (`20270101180000_vercel_gateway_key.sql`) is run by Lovable. Until then the key stays on the reader's device, the app says so, and it moves to the account by itself later. Logging out clears it from the device.

## Not done

Images, video and book-figure descriptions still need an OpenRouter key.

## Checked, and not

- `npx vite build && node docs/vercel-gateway/check.mjs [shots dir]`: the signed-in app with live model lists and a scripted Gateway.
- The real API accepted the shape of every request we send (tools, cache marks, pictures, thinking sent back), tried with a bad key: it checks shape before key.
- **Never run with a real key.** So a real streamed reply in a browser, and how 402/403/429 arrive there, are unproven.
