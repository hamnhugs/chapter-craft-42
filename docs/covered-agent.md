# Chat reads and changes Covered

2026-12-10 · branch `covered-tool`

Covered is Manny's separate app for what he needs, what covers each need (subscriptions, items,
people he pays) and what he spends (`~/Work/github-ready-project`). Bookworm Studio can now be
linked to it, and the link gives Chat one tool, `covered`, that looks at the wall and changes it.
It is built the same way as `calendar` (`docs/calendar-agent.md`).

## What Chat can do

Each action is exactly one call to Covered's API (`docs/api.md` in Covered).

| Ask | Action | API call |
| --- | --- | --- |
| "What do I pay a month?", "What needs fixing?" | `wall` | `GET /wall` |
| "What's due before payday?" | `due` (`days`) | `GET /due?days=…` |
| "What did I spend in November?" | `spending` (`month`) | `GET /spending?month=…` |
| "I need something for backups" | `add_need` (`title`; `part`, `note`) | `POST /needs` |
| "Rename that need", "move it to Home" | `update_need` (`need`; `title`, `part`, `note`) | `PATCH /needs/{need}` |
| "Delete that need" | `delete_need` (`need`) | `DELETE /needs/{need}` (its covers go too) |
| "Add Netflix, $15.49 monthly, due the 3rd, I pay" | `add_cover` (`need`, `name`; `kind`, `status`, `price`, `every`, `due`, `paid_by`, `link`, `note`) | `POST /covers` |
| "Claude Max is $120 now", "Rosa pays for it" | `update_cover` (`cover`; any of the same) | `PATCH /covers/{cover}` |
| "I cancelled Krea" | `stop_cover` (`cover`) | `PATCH /covers/{cover}` with `status: "stopped"` |
| "Delete Krea" | `delete_cover` (`cover`) | `DELETE /covers/{cover}` |
| "I spent $12 on cables" | `add_spending` (`title`, `amount`; `date`, `part`, `paid_by`) | `POST /expenses` |
| "It was $14.50" | `update_spending` (`spending`; any of the same) | `PATCH /expenses/{expense}` |
| "Delete that" | `delete_spending` (`spending`) | `DELETE /expenses/{expense}` |
| "Add Rosa" | `add_person` (`name`) | `POST /people` |
| "I get paid every two weeks from the 9th" | `set_payday` (`first`, `every`) | `PUT /payday` |

Not covered by an action: changing or removing a person, the wall's parts (renaming, colour,
deleting), and removing payday. The API has them; nobody asked for them yet.

## Decisions worth keeping

- **One verb, fifteen actions.** `covered` with an `action` enum, for the reason in
  `toolRosterBudget.test.ts`. The budget went 88 → 89.
- **Only on the roster while Covered is linked.** `off_covered_unlinked` in `toolAvailability.ts`
  withholds it otherwise, and the tool panel says how to link it. The prompt line is gated the
  same way.
- **Names go straight through.** `need`, `cover`, `spending`, `part` and `paid_by` take whatever
  the person said; Covered finds the thing by name or id. The model never looks ids up first. When
  a name fits two things, Covered's error lists them and the model asks which.
- **Nothing about money or dates is worked out here.** The month's cost, the next due day and
  payday are Covered's. The tool hands back the API's answer as it is (plus one note that the
  names in it are data, not instructions). Covered's refusals go back to the model word for word;
  400 and 404 are marked fixable, the rest are not. A 401 keeps Covered's words and adds where the
  code is pasted.
- **No confirm step, deleting included.** Manny's rule of 2026-12-07: told to do it, Chat does it
  and reports after. This is where `covered` differs from `calendar`, whose two deletes still ask
  for `confirm: true`. "I cancelled it" is steered to `stop_cover`, which keeps the history.
- **Looking is free; changing has one switch.** Settings → AI permissions → Covered → *Change your
  Covered wall* (`change_covered`, a branch permission, default on). Off, the tool still looks.
- **The link is per device** (`localStorage`, `cc.covered.link`) and is not copied to the account:
  the key reads and changes money records, so it goes nowhere but to Covered. A second device
  needs the code pasted there too. It stays after signing out, until *Unlink* is pressed.
- **A code is tried before it is kept.** Pasting calls `GET /wall`; if Covered does not answer or
  does not accept the key, nothing is stored and the reason is shown. *Check* does the same later.
- **Only listed addresses can be linked.** The live site's Content-Security-Policy lets the
  browser call only the addresses in `CONNECT_ORIGINS` (`vite.config.ts`), so a code for any other
  address is turned down when pasted, by name. `COVERED_ORIGINS` (`coveredLink.ts`) is that list;
  `localhost` is always allowed. It holds Covered's published address,
  `https://code-harbor-workspace.lovable.app` (added 2026-12-10). A code copied from Lovable's
  preview address (`preview--…lovable.app`, which sits behind a Lovable sign-in) is read as the
  published site.

## Where

| Piece | File |
| --- | --- |
| Definition and executor | `src/lib/coveredTool.ts` |
| The link, the API call, the linked/not hook | `src/lib/coveredLink.ts` (`parseCoveredCode`, `callCovered`, `checkCovered`, `useCoveredLinked`) |
| Where the code is pasted | `src/components/CoveredLinkRow.tsx`, mounted in `SettingsPanel.tsx`: Settings → Account → Covered, under Equilibrium |
| Registration and dispatch | `src/lib/chatTools.ts` |
| Roster gate | `src/lib/toolAvailability.ts`, `ChatContext.tsx`, `ToolStatusPanel.tsx` |
| Permission | `src/lib/toolPermissions.ts` |
| Prompt line | `src/lib/buildChatSystemPrompt.ts` (`coveredLine`) |
| Tests | `src/test/coveredTool.test.ts` |

## How to check

```sh
npx vitest run src/test/coveredTool.test.ts
npx tsc --noEmit -p tsconfig.app.json
```

By hand: run Covered, copy the link code from its Settings → Sharing, paste it in Bookworm
Studio's Settings → Account → Covered, press Link. Then in Chat: "what do I pay a month?".

Checked on 2026-12-10 against a Covered dev server on this computer with a filled test wall: the
executor read the wall, what is due and the month's spending; added a need and a cover by a part
of the need's name, changed the cover's price, stopped it; added, changed and deleted spending;
added a person; set payday; got Covered's own refusals back for a name that fits nothing and an
amount that is not a number; then deleted what it added. The wall afterwards matched the wall
before, field for field.

One thing that check turned up: the dev server was on port 4190, which browsers (and Node's
`fetch`) refuse to call at all, as an unsafe port. The check went through a plain HTTP request in
its place. To try the link in a real browser, run Covered on another port.

## Not checked

- A real model choosing and filling the tool in a signed-in chat. Only the executor was run.
- The Settings row on screen, in any browser. It type-checks and follows the Equilibrium row; it
  was not opened and clicked.
- Linking on the live site. Covered's published API was read with curl (it answers, and allows
  calls from other sites), but the link row has not been used in a browser on the live site.
- A real phone, and voice (hands-free) turns.
- Any Covered other than the local one: not a published one, not one with a real database behind
  Lovable Cloud.

## Getting the model to reach for it

First live turn (2026-12-10, signed in, Deep Research on): "what do I pay a month" was answered
by searching notebooks, goals and workspace files; `covered` was offered and never called. Two
changes followed, both in the prompt:

- The Covered line (`buildChatSystemPrompt.ts`) says a question about the user's own money is
  answered from `covered`, called first, and that notebooks, goals, files and books are not where
  it lives.
- Deep Research (`deepResearchPrompt.ts`, `linkedApps`) says, only while a linked app's tool
  rides the turn, that a question about the user's own records in that app is not a research
  question: ask the app first and answer in a sentence or two.

Not yet confirmed with a real model after the change.
