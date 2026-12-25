# Screen fit: does every screen and popup suit every window size?

2026-12-25. Started from one report: the "Import from YouTube" dialog did not
adapt to the window. Became an audit of the whole app at 14 window sizes, from
320x568 to 2560x1440, including 956x506 / 476x506 (a 1080p laptop at 2x scale)
and 1280x256 (WCAG 2.2's 400% zoom case).

## The YouTube dialog

The shared dialog is a CSS grid, and a plain grid column will not go narrower
than its longest unbroken line. One long video title or link made the content
1151px wide inside a 672px dialog, so text was cut and **Extract was pushed out
of the box at every size, 2560px included**. It only showed once an account had
such a video in its list. The Trash had the same fault.

Shots (`shots/`): `youtube-before.png`, `youtube-after.png`.

## What changed

| # | Change | Where |
|---|---|---|
| 1 | Every dialog's column is `minmax(0,1fr)`: long text shortens or wraps, never widens the box. Alerts keep a margin on phones. | `ui/dialog.tsx`, `ui/alert-dialog.tsx` |
| 2 | Popups follow a window being resized at once (`duration-200` alone made *every* property trail by 200ms). | same |
| 3 | YouTube importer rebuilt: title and ✕ stay put, link field first, layout by the dialog's own width (container query), status colours readable on light themes. | `Library.tsx`, `VideoTranscript.tsx`, `index.css` `.cc-yt` |
| 4 | Menus are capped to the room there is and scroll. | `ui/dropdown-menu.tsx` and the three that set their own cap |
| 5 | Under 360px tall, a popup scrolls as one piece; pinned header + footer left a 52px slot. Same idea in the model picker under 300px. | `index.css`, `model-picker.css` |
| 6 | Settings rows lay out by their own width. "Compare models and prices" stuck out of its card at 956x506. | `SettingsUI.tsx`, `.cc-set-*` |
| 7 | Icons are empty boxes until the icon font is in. They were long words ("psychology") that ran over labels and pushed phone screens sideways. | `main.tsx`, `index.css`, `scripts/fontLinks.ts` (`display=block`) |
| 8 | Touch: buttons are at least 24x24; a popup's ✕ is 44x44. | `index.css`, `ui/dialog.tsx`, `ui/sheet.tsx` |
| 9 | Big monitors: the 85% mouse-screen text grows back to 100% between 1600 and 2560 wide. | `index.css` |
| 10 | `100vh` page heights became `dvh`. | pages |

## Rules for new UI

- Size a component by its own box (`@container`), not the window, if it can sit beside something.
- Text that can be long needs `min-w-0` + `truncate` / `line-clamp`, all the way up.
- Cap heights with `dvh`; cap menus with Radix's `available-height`.

## Checked against

Baseline status from webstatus.dev on 2026-12-25. Used: container queries, dvh,
`:has`-free CSS, `color-mix` (all long-standing). **Not** used, as too new to
rely on: anchor positioning (Baseline 2026-12-08), `dialog closedby`
(2026-12-14), `field-sizing` (2026-06-16), scroll-state queries (Chromium only).
Size targets: WCAG 2.2 1.4.10 (320 wide, 256 tall) and 2.5.8 (24px targets).

## Running the audit

    NODE_ENV=development npx vite build --outDir /tmp/fit
    docs/screen-fit/run.sh /tmp/fit /tmp/fit-out        # about a minute
    python3 docs/screen-fit/summary.py /tmp/fit-out

The real signed-in app against made-up data served inside the test browser; it
never reaches the hosted database. `shoot.mjs` takes pictures of one view.

Same audit, same 63 views, before → after: small touch targets 220 → 16,
squeezed 14 → 0, everything else 17 → 3.

## Left, on purpose or unknown

- The 3 left are one card menu at 320 wide when the window is resized *while it
  is open*; opened at 320 it fits.
- Small targets left are text links.
- At 1280x256 Chat's conversation is 63px tall. Hiding rows would hide controls.
- Book cards are sampled (2 per kind); about 14 buttons per run are not reached
  in the time allowed. Not a proof that nothing is left.
- Headless Chromium only: no real phone, Safari or Firefox.
