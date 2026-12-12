# Android split screen and small windows

2026-12-11. Makes Chapter Craft usable when Android users run it in half the
screen (or a third, or a short landscape strip) beside another app.

Research behind it: `~/Work/reports/Android split screen for Chapter Craft.md`
(notes in `~/Work/research_notes/Android split screen for Chapter Craft/`).

## What changed

| # | Change | Where |
|---|---|---|
| 1 | **Compact-height tier** (`max-height: 479.98px`, Android's own "compact height" size class). Dock 2.625rem with only the open tab labelled; top bar ~43px (smaller wordmark, tighter buttons; Settings stays reachable); Chat log/composer padding trimmed. | `src/styles/arena.css`, `src/index.css` |
| 2 | **Composer fits the window.** Autogrow caps at `min(220px, 30% of window)`; an empty box is one line in short or very narrow windows (it used to size itself to the 3-line placeholder); mention popup capped at 40svh. | `src/components/ChatPanel.tsx`, `src/index.css` |
| 3 | **Keyboard resizes the page on Android.** `interactive-widget=resizes-content` added to the viewport meta (no-op on Safari; the Workspace's visual-viewport JS path is unchanged). New `useKeyboardOpen` sets `cc-keyboard-open` on `<html>` while a text field is focused and the window has shrunk by a keyboard (≥120px, or 30% of a short window, min 80px); the dock steps aside, and in short windows the Chat context rows do too. | `index.html`, `src/lib/keyboardOpen.ts`, `src/hooks/useKeyboardOpen.ts`, `src/pages/Index.tsx`, `src/styles/arena.css`; tests `src/test/keyboardOpen.test.ts`, `src/test/visualViewport.test.ts` |
| 4 | **No portrait lock.** Web manifest `orientation: "any"`; TWA `orientation: 'any'`, `setRequestedOrientation(UNSPECIFIED)`, `resizeableActivity="true"`, `targetSdkVersion 36` (Play requires 36 for updates since 31 Aug 2026). Android 16+ ignores portrait locks in multi-window and on large screens anyway. | `public/manifest.json`, `android/` |
| 5 | **Popups never taller than the window.** AlertDialog gets `max-h-[calc(100dvh-1.5rem)] overflow-y-auto`; every `max-h-[NNvh]` popup/sheet became `dvh`. | `src/components/ui/alert-dialog.tsx` + 13 components |
| 7 | Copy-text sheet picks bottom/side from the **live** window width (a split divider can cross 640px while it is open). | `src/components/CopyTextSheet.tsx` |
| 8 | Media frames: no 320px floor on the resize clamp; height tiers capped at 70svh. Onboarding tip card: no worm art and hugs the slim bar under 480 tall. Welcome announcement image capped at 35svh. | `MediaFrame.tsx`, `WormCoach.tsx`, `arena.css`, `WelcomeGate.tsx` |

Not done, on purpose:

- **Report item 6** (height-gate Settings' two panes and the Library's column
  count): in an 800×300 window *more* columns means *shorter* cards, so the
  six-column grid and list-beside-detail Settings are the better layout there.
- **Report item 9** (pause theme rooms when the window lacks focus): in split
  screen the app is still in view while the other app has focus, so frozen
  rooms would look broken. The speed audit's idle rest already applies.
- `LibraryDeck`'s card-menu side is read when the menu opens, which is already
  live enough.

## Measured (headless Chromium, touch emulation on)

`npm run shoot:split` → `docs/split-screen/shots/` (PNGs + `metrics.json`).
Heights in CSS px. "keyboard" rows: composer focused, window shrunk to ~55%
the way `resizes-content` does.

| View | Window | Header | Dock | Composer | Conversation |
|---|---|---|---|---|---|
| third-412x260-chat | 412×260 | 43 | 43 | 72 | 73 |
| third-412x260-keyboard | 412×143 | 43 | – | 72 | 28 |
| half-360x350-chat | 360×350 | 43 | 43 | 72 | 163 |
| half-360x350-keyboard | 360×193 | 43 | – | 72 | 78 |
| half-412x400-chat | 412×400 | 43 | 43 | 72 | 213 |
| half-412x400-keyboard | 412×220 | 43 | – | 72 | 105 |
| land-half-450x300-chat | 450×300 | 43 | 43 | 72 | 113 |
| land-split-800x300-chat | 800×300 | 43 | 43 | 72 | 113 |
| tablet-third-280x650-chat | 280×650 | 55 | 65 | 100 | 393 |
| phone-land-915x412-chat | 915×412 | 43 | 43 | 72 | 225 |
| phone-360x780-chat | 360×780 | 55 | 65 | 134 | 489 |
| desk-956x506-chat | 956×506 | 47 | 49 | 92 | 287 |

Before (360×350 half window): composer 126, conversation 107, and with the
keyboard up the dock sat under the keys. No size in the matrix scrolls
sideways; no page errors.

## Still unchecked

- Never run on a real Android phone in split screen. Everything above is
  headless Chromium with emulated touch; the keyboard is simulated by
  shrinking the window. Real split-screen sizes are estimates (Google
  publishes none).
- The TWA changes (orientation, targetSdk 36) are not built locally; the
  `build-apk` workflow can be run on this branch to check it compiles.
- `resizes-content` changes `innerHeight` when the keyboard opens; the
  Workspace overlay's visual-viewport sampling should now see matching
  heights, but check the Workspace drawer with the keyboard up on a phone.
