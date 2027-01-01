# The front door

What someone meets before they trust the app with a book. Built 2026-12-31.

## The front page

`src/front/` (words, looks, the sample book) is written **into `index.html`** by `scripts/frontDoor.ts`. A stranger gets it with the page itself and downloads one small script; before, they waited for the whole app to be shown a sign-in box.

An inline **gate** runs before the first paint and decides:

- signed in, coming back from a sign-in page, a link into the app (`#/…`), the Android app or an installed copy: straight into the app, whose files are asked for on the spot;
- anyone else: the front page. `src/entry.ts` loads the app when they press Start free or Sign in.

Inline scripts are still banned by the security policy. The build adds a hash for the ones it wrote itself (`vite.config.ts`).

The page opens on **five books you run by voice**, then a book you can talk to (why: `POSITIONING.md`, and before it `LANDING-AUDIT.md`). The five books are real, with real lines from Project Gutenberg. Going back to one carries on from the word it was stopped at, two of them disagree about being alone, and "save that" refuses until there is an answer to save, as in the app. Eight pages say what Bookworm does. Asking, by typing, tapping or the microphone, lights the words that answer and turns to their page; asked aloud, it answers aloud and listens again.

- `front.html` the words. Each answer is a `<span id="w-…">` printed on a page.
- `pages.ts` what it can be asked: no AI, no request, and "it isn't here" when nothing matches. New words on the page need a line here, and `frontPage.test.ts` checks that each answer is really printed and each link lands where it says.
- `front.ts` the voice, the microphone and the reading along. Many phone voices never say which word they are on, so the words keep their own time until one does.
- `spoken.ts`, `clips.json`, `public/voice/` what it says, recorded with Inworld (`inworld-tts-2`, `timestampType: "WORD"`). The lit word is read off the player's own clock on every frame; device voices often don't report their place, which is why the light used to drift. **After changing any spoken words run `node docs/front-door/record.mjs`**: it records only what changed, and a test fails until you do. If a recording won't play, the device's voice says it. Checked by `ONLY=recorded` in `look.mjs`; `STAND_IN=1` makes beeps when there is no key. Bluetooth earphones add a delay no web page can see.
- `worm.ts` the app's own worm, drawn without React. It wears its glasses, like in the ads.

Say only what the app can do today. Left out on purpose: Word files (they upload but can't be read), driving (never tested, not safe to suggest), "every answer is right", other people's praise (there is none yet).

`node docs/front-door/og.mjs` redraws the share picture after a change to the headline.

Inside Instagram, TikTok and other social apps Google refuses to sign people in, so `Auth.tsx` offers email there (`src/lib/socialApp.ts`).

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
npx vitest run src/test/frontDoor.test.ts src/test/frontPage.test.ts
```

Never tried with a real model, a real reset email or a real deletion.
