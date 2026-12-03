# Widgets in Chat: cards, one live view, and the bar that slides it

2026-12-03 · branch `new1`

Chat can now SHOW another program, not only talk about it. The calendar (Equilibrium) is the first
one. Ask "what's on today?" and a card appears under the reply; ask for the week and the live
calendar opens inside Chat. Nobody leaves the conversation, and Equilibrium itself is not moved
here: every look and every change is still one call to its API.

The design and its sources are in `~/Work/reports/Chat calendar widget design.md`. The short
version of why it is built this way:

- **Cards first, a larger view on request.** This is the pattern Microsoft documents for Copilot,
  OpenAI for ChatGPT apps, and Claude ships: a small card in the conversation, and one larger
  surface for anything that does not fit a card.
- **A card is a record; exactly one view is live.** A card shows what Chat read or changed at that
  moment and never refetches. Only the newest card is drawn in full; older ones fold to a line with
  "as of 8:46am" and an *Open calendar* button. So the transcript never shows two "current" weeks.
- **The composer stays at the bottom.** The live view sits above it. A phone's keyboard covers
  whatever is at the bottom, so a widget under the composer would vanish every time someone typed.
- **The bar has stops.** One line, half, full. Dragging is an extra; each stop is also a tap and an
  arrow key (WCAG 2.2 SC 2.5.7 asks for a tap alternative to any drag).
- **Voice says one sentence; the screen carries the rest.** The prompt tells the model the user
  sees the calendar, so it never reads a schedule out item by item.

## What it looks like

| Screen | The live view |
| --- | --- |
| Laptop (820px wide and up; 1280 when the Workspace column is docked) | A column beside the chat, 340px, or half the window at "full". |
| Half-tile and phone | A sheet above the composer: one line, about half, or all of the chat's room. |

Screenshots (from the lab page below): `docs/chat-widgets/`. `laptop-cards.png` and
`phone-cards.png` show the three kinds of card; `laptop-live.png`, `tile-live.png`,
`phone-live.png`, `phone-full.png` the live view; `laptop-bar.png` the one-line bar.

On a phone the view folds to its bar while the composer has focus (the keyboard is up) and comes
back afterwards, and the Back button folds an open view instead of leaving the app.

## What Chat does

| Ask | What happens |
| --- | --- |
| "What's on today?" | `calendar` `today` → a day card. An open live view moves to that day. |
| "Show me my week" | `calendar` `week` → the live view opens (a week does not fit a card) and a small week card records it. |
| "Add 20 minutes to call the bank tomorrow" | The change, a one-line receipt card, and the live view glows what changed. |
| "Half an hour of Dune before bed every night" | `add_block` with `day: "every day"` and a weekly task carrying `book_id`: seven blocks from one call, each night's task tied to the book. |
| "Open the calendar", "make it bigger", "close it" | `open_view` with `view: "widget"`, `widget: "calendar"` or `"none"`, `size`. |

A task tied to a book shows the book's name as a chip. In the live view the chip opens the book in
the Read tab; a receipt card for it has an *Open book* button. The tie itself lives in Equilibrium
(`link` on a task, `docs/api.md` there), so it survives reloads and other devices.

In the live view a task can be ticked done with a tap; everything else is by asking.

## The worm

It reacts through `wormGesture()` (`src/lib/wormGesture.ts`), an event the worm's hook listens for:

- a card arriving: a small nod, and the card rises from the worm's corner;
- something finished: the cheer, at most once every 20 seconds (a quick pop in between);
- a time moved or changed: one bite;
- a change that failed: its "oops" face.

None of it delays anything: a card can be tapped from its first frame.

Two changes to the worm itself:

- **Sleepy, never sick.** A low schedule-health number used to bring stubble, a sewn-on patch, a
  grey body and a fly. Showing someone their lapse is the best-evidenced way to make them stop
  coming back, so the worm now only gets drowsy: nightcap, heavy lids, bags under the eyes, a slump.
  The same drawing code is shared with Equilibrium (`scripts/sync-worm.sh` there).
- **Lively, Calm, Hidden.** The Companion row in the chat's tools sheet steps through the three.
  Calm holds a still pose per mood and changes by fading, exactly as under the device's
  reduced-motion setting, which also makes Calm the starting choice.

## Adding another plugin

1. Make a folder beside `src/plugins/calendar/` that exports a `WidgetPlugin` (`src/plugins/types.ts`):
   a `Card` for the transcript, a `Surface` for the live view, `usePeek` for the bar's one line,
   `summary` for a card's one line, and `unavailable` for "what is missing".
2. Add it to `WIDGET_PLUGINS` and `WIDGET_PLUGIN_IDS` in `src/plugins/registry.ts`. That alone puts
   it in `open_view`'s list.
3. Have its chat tool return `event.widget = { plugin, kind, data, at }` on what it wants shown.
   The record is saved with the message, so keep `data` small: what the card draws, nothing more.
4. Keep the real data in the other program. A plugin has a live store that asks again, not a copy.

A card must stay inside the published limits for inline cards: no scrolling inside it, no tabs,
two buttons at most.

## Where

| Piece | File |
| --- | --- |
| Plugin contract, registry | `src/plugins/types.ts`, `src/plugins/registry.ts` |
| Calendar: data shapes, live store | `src/plugins/calendar/calendarData.ts`, `calendarLive.ts` |
| Calendar: card, live view, shared day list | `src/plugins/calendar/CalendarCard.tsx`, `CalendarSurface.tsx`, `Agenda.tsx` |
| The live view's store and the bar's stops | `src/lib/widgetSurface.ts` |
| The bar, the sheet, the side column | `src/components/WidgetDock.tsx` |
| A card in the transcript | `src/components/WidgetCard.tsx`, wired in `ChatPanel.tsx` |
| Styles | `src/styles/widgets.css` |
| Calendar tool (cards, books, "every day") | `src/lib/calendarTool.ts` |
| `open_view` widget view | `src/lib/chatTools.ts` |
| Tests | `src/test/chatWidgets.test.ts` |
| Lab | `#/arena-lab?widgets` (`&peek`, `&half`, `&full`, `&day`), dev only, a made-up week |

## Not checked

- A real model in a signed-in chat: choosing `week`, passing `book_id`, keeping its answer to a
  sentence. The executor and every screen were run; the model's side was not.
- A real phone: the keyboard fold, the Back button, dragging the bar with a finger, and whether
  iOS's edge swipe or pull-to-refresh fight the sheet.
- Hands-free with the pocket screen on: while it is armed it covers the chat, widget included.
- Equilibrium's published Lovable site only gets the `link` field after Publish → Update there.
  Until then a calendar linked to that site drops the book tie (the task itself is still made).

## Not built

From the report's list of worm ideas, these were left out: the worm reading a tiny book during a
reading block, dragging a card onto the worm, a bookmark ribbon on the next task, a rarer set of
celebrations for harder sessions, and holding reactions back for later weeks. A "proposed" card
that waits for a yes was also not built: deleting already asks first, and other changes go through
at once, as before.
