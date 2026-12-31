# The front door

What someone meets before they trust the app with a book. Built 2026-12-31.

## The front page

`src/front/` (words, looks, the sample book) is written **into `index.html`** by `scripts/frontDoor.ts`. A stranger gets it with the page itself and downloads one small script; before, they waited for the whole app to be shown a sign-in box.

An inline **gate** runs before the first paint and decides:

- signed in, coming back from a sign-in page, a link into the app (`#/…`), the Android app or an installed copy: straight into the app, whose files are asked for on the spot;
- anyone else: the front page. `src/entry.ts` loads the app when they press Start free or Sign in.

Inline scripts are still banned by the security policy. The build adds a hash for the ones it wrote itself (`vite.config.ts`).

The sample answers are prepared, cost nothing, and say so on the page.

`public/privacy.html`, `contact.html` and `delete-account.html` are plain files: they work with no app, which app stores ask for. Change what the app stores or who it sends things to, and the privacy page has to change too. `public/og.png` is the picture shown when a link is shared.

## Free first questions

A new person's first questions are answered with no second sign-in. In the app this is a provider of its own, `starter:` (`src/lib/providers/starterAdapter.ts`, `src/lib/starter.ts`). It is offered in the walkthrough, never picked behind anyone's back, and it is not a built-in model: the server decides which one answers.

What keeps the bill down:

| Limit | Where | Starts at |
| --- | --- | --- |
| Questions each | `starter_settings.questions_each` | 20 |
| Dollars each | `usd_each` | $0.75 |
| Requests each (tool rounds, quiet jobs) | `requests_each` | 200 |
| **Dollars a month, everyone together** | `usd_month` | **$10** |

`starter-chat` sets aside the most a request could cost **before** sending it, one at a time under a lock, then replaces that with the real cost. The month can't go over the cap however many people ask at once. If the model in `starter_settings` is changed, change `price_in` and `price_out` with it. Admin → Messages & free questions has the switch, the cap and this month's spending.

Until the migration and the function are live, `starter_status` fails and the walkthrough offers the OpenRouter sign-in as before.

## The account

- **Forgot password**: the link works in any browser, because it is asked for by a client without PKCE. It comes back as `/?reset=1`, which opens `pages/NewPassword.tsx`.
- **Delete account** (Settings → Account): asks the database whether it is allowed, removes the files, then the rows and the account. A running monthly plan stops it before anything is touched.
- **Admin pages** say whether a key is saved, never what it is. The client also drops raw keys from a database that still sends them.

## Checking it

```
npx vite build && node docs/front-door/look.mjs /tmp/shots   # about 40 seconds
npx vitest run src/test/frontDoor.test.ts
```

Never tried with a real model, a real reset email or a real deletion.
