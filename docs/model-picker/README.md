# Model picker

Built 2026-12-25. A chip in Chat's top corner names the model that answers;
tapping it opens every chat model OpenRouter serves, in one ranked list, with
price, release date, test scores and a picture of its last 30 days of use.
Also opened from Chat's tools sheet (`+` → Model) and Settings.

## Where the facts come from

| Shown | Source | Key needed |
|---|---|---|
| Rank | order of `GET /api/v1/models?sort=top-weekly` | no |
| Price, long-prompt price, release and switch-off dates, scores (Artificial Analysis) | the same response | no |
| Who runs it | `/models/{id}/endpoints` | no |
| 30-day chart, week-on-week change | `/datasets/rankings-daily` (top 50 a day, CC BY 4.0, credited on the page) | the reader's own |
| Balance, spend today / week / month | `/credits`, `/key` | the reader's own |
| "You've paid $x" per model | `usage.cost` on each reply, kept on this device (`lib/modelSpend.ts`) | – |

- A rank counts models, not listings: `:free` and `:tee` share the base model's
  place; `:batch` ids, `~latest` aliases and embeddings are left out. It can
  differ a little from openrouter.ai/rankings, which merges things its own way.
- "Released" is the day OpenRouter listed the model.
- "Per reply" uses this device's own average after three replies, until then
  12,000 tokens in and 500 out. That starting figure is an estimate, and the
  page says which one it used.
- No chart is ever made up: outside the top 50, or without a key, the page says so.

## The saved list

The Saved tab is the list every other model menu chooses from. Built 2026-12-25:

- **Add** without leaving: the bookmark on any row, Save on a model's page, or
  search on the Saved tab, which also shows matches that aren't on it yet.
  Saving never changes the model in use. An OpenRouter id typed in full
  (`openai/gpt-6:nitro`) is checked with OpenRouter, then saved.
- **Remove** with the bin on the Saved tab, the filled bookmark elsewhere, or
  Delete from the list. No "are you sure": the strip at the foot offers Undo,
  and it does not time out. The app's own toasts sit under this window.
- Removing the model in use hands over to the next saved chat model that has a
  key, and says which. The last one can't be removed.
- Row buttons follow the ARIA practices guide's listbox-actions pattern
  (`aria-actions`, ARIA 1.3 draft). It is barely supported yet, so S and
  Delete, and the button on the model's page, do the same.

Browser check: `node docs/model-picker/saved.mjs` (six themes).

## Connecting without leaving

OpenRouter refuses to be framed (`frame-ancestors 'self'`), so its sign-in
cannot be embedded. `ConnectOpenRouter` opens a small window over the app
instead (OAuth PKCE); `public/openrouter-callback.html` passes the one-time
code back over a BroadcastChannel and closes itself. If no tab answers (the
Android app hands the window to Chrome), it shows the code to copy and the
panel has a box for it. The setup helper uses the same panel; the old
whole-page redirect is gone. Adding credit also opens in a small window.

## The stage

`src/lib/modelStage/` — one painter per theme, each drawing the same numbers by
its room's law: neon tube, aurora curtain, scope trace, sticks of gum, steel
under dust (the dust is the model's age), ink and gilding. Painters are pure
functions of the frame. Motion stops within 4.8 s; reduced motion is one still.
Choosing a model has its own moment in each (marquee, corona, arc, sugar, dust
blown off, wax seal).

## Checking it

    npx vitest run src/test/modelMarket.test.ts src/test/modelStage.test.ts src/test/openrouterConnect.test.ts
    node docs/model-picker/shoot.mjs

The script runs the real pop-up flow against a stand-in OpenRouter in all six
themes at 956x506, 476x506 and 390x800. In `shots/` the models and prices are
real; the balance and the usage chart are made up.

## Not seen yet

- A real OpenRouter account going through the sign-in window.
- A real phone, the Android app, Safari.
- Motion was judged from stills.
