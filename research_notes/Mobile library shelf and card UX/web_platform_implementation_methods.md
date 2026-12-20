# Web platform and React implementation methods for mobile shelf tabs and card popovers (state as of 2026-11-13)

Conventions used in these notes:

- "BCD" = MDN browser-compat-data `main` branch, read on 2026-11-13. It is the data behind MDN and caniuse tables. Mobile Chrome and iOS Safari mirror the desktop version numbers unless stated.
- Release dates used to turn versions into dates (BCD `browsers/*.json`, read 2026-11-13): Chrome 133 = 2025-02-04, 134 = 2025-03-04, 135 = 2025-04-01, 144 = 2026-01-13, 151 = 2026-07-28, 157 = 2026-11-03 (current). Safari iOS 17.4 = 2024-03-05, 17.5 = 2024-05-13, 18.2 = 2024-12-11, 26.0 = 2025-09-15, 26.2 = 2025-12-12, 27.0 = 2026-09-14, 27.2 = 2026-10-26 (current), 27.3 = beta, no date. Firefox 144 = 2025-10-14, 147 = 2026-01-13, 153 = 2026-07-21, 159 = 2026-10-27, 160 = 2026-11-10 (current). — [BCD chrome.json](https://github.com/mdn/browser-compat-data/blob/main/browsers/chrome.json), [BCD safari_ios.json](https://github.com/mdn/browser-compat-data/blob/main/browsers/safari_ios.json), [BCD firefox.json](https://github.com/mdn/browser-compat-data/blob/main/browsers/firefox.json)
- Local fact about the target repo (read from `/home/hamnhugs/Work/chapter-craft-42/package.json`, not a web source): it pins `@radix-ui/react-dropdown-menu ^2.1.15`, `@radix-ui/react-dialog ^1.1.14`, `cmdk ^1.1.1`, `react ^18.3.1`; `vaul` was not found in the grep.

## Horizontal scrollers: scroll-snap, overscroll-behavior, hidden scrollbars, sticky pinned button, edge fades, scrolling the active tab into view, iOS pitfalls

### Takeaway
Every building block for a snap-scrolling tab row with a pinned trailing button (scroll-snap, `position: sticky`, `scrollbar-width`, `mask-image`, `scroll-margin`, `scrollIntoView` options) is supported in current mobile Chrome and Safari; the one documented iOS trap is smooth `scrollIntoView` inside a scroll-snap container, where `scrollTo({ left, behavior: "smooth" })` on the container is the reported workaround. I found no source that documents a sticky-in-horizontal-scroller bug on iOS, so that part must be device-tested.

### Cited Findings
- `scroll-snap-type`: Chrome 69, Safari 11, Firefox 99 (Firefox Android 68). `scroll-snap-stop`: Chrome 75, Safari 15, Firefox 103. — [BCD scroll-snap-type](https://github.com/mdn/browser-compat-data/blob/main/css/properties/scroll-snap-type.json), [BCD scroll-snap-stop](https://github.com/mdn/browser-compat-data/blob/main/css/properties/scroll-snap-stop.json) (read 2026-11-13)
- `scroll-margin`: Chrome 69, Safari 14.1 (iOS 14.5), Firefox 90. — [BCD scroll-margin](https://github.com/mdn/browser-compat-data/blob/main/css/properties/scroll-margin.json) (read 2026-11-13)
- `scrollIntoView(options)` (the `{ behavior, block, inline }` object): Chrome 61, Safari 14, Firefox 36. — [BCD Element.json](https://github.com/mdn/browser-compat-data/blob/main/api/Element.json) (read 2026-11-13)
- `position: sticky` (unprefixed): Chrome 56, Safari 13, Firefox 32. — [BCD position](https://github.com/mdn/browser-compat-data/blob/main/css/properties/position.json) (read 2026-11-13)
- `scrollbar-width` (so `scrollbar-width: none` hides the bar): Chrome 121, Safari 18.2 (2024-12-11), Firefox 64. `scrollbar-color`: Chrome 121, Safari 26.2, Firefox 64. `scrollbar-gutter`: Chrome 94, Safari 18.2, Firefox 97. — [BCD scrollbar-width](https://github.com/mdn/browser-compat-data/blob/main/css/properties/scrollbar-width.json), [BCD scrollbar-color](https://github.com/mdn/browser-compat-data/blob/main/css/properties/scrollbar-color.json), [BCD scrollbar-gutter](https://github.com/mdn/browser-compat-data/blob/main/css/properties/scrollbar-gutter.json) (read 2026-11-13)
- `mask-image` unprefixed: Chrome 120, Safari 15.4, Firefox 53; `-webkit-mask-image` works back to Chrome 1 / Safari 4. — [BCD mask-image](https://github.com/mdn/browser-compat-data/blob/main/css/properties/mask-image.json) (read 2026-11-13)
- `overscroll-behavior`: Safari 16+ is flagged partial with the note "The property has no effect on scroll containers that have no scrollable overflow" (WebKit bug 243452). Chrome had the same limitation from 63 until it was fixed in 144 (2026-01-13); Firefox from 59 until 150. — [BCD overscroll-behavior](https://github.com/mdn/browser-compat-data/blob/main/css/properties/overscroll-behavior.json) (read 2026-11-13)
- iOS pitfall, smooth scroll + snap: WebKit bug 245722 ("Smooth scroll in viewport with scroll-snap fails on iOS") is reported by commenters as still failing on iOS 18.1 and an iOS 26 beta; the browser starts the smooth scroll and then snaps back to the previous snap position. — [WebKit bug 245722](https://bugs.webkit.org/show_bug.cgi?id=245722) (as summarised by search on 2026-11-13; I did not open the bug page itself)
- For horizontal snap containers, WebKit bug 262287 has a reporter stating the failure does not happen when `scrollTo` with `behavior: 'smooth'` is called instead, and a commenter saying it seems to occur only when the scroll container is not the body. — [WebKit bug 262287](https://bugs.webkit.org/show_bug.cgi?id=262287) (search summary, 2026-11-13; bug page not opened)
- Safari 26.2 (2025-12-12) fixed "incorrect z-ordering for `position: sticky` elements" and sticky elements disappearing during rubber-band scrolling at the viewport edge. — [WebKit Features for Safari 26.2](https://webkit.org/blog/17640/webkit-features-for-safari-26-2/) (2025-12-12)
- `scroll-initial-target` (start a scroller at a given child without JS) is Chromium-only: Chrome 133, Safari no, Firefox no. — [BCD scroll-initial-target](https://github.com/mdn/browser-compat-data/blob/main/css/properties/scroll-initial-target.json) (read 2026-11-13)

### Inferences
- A pattern that uses only cross-browser features (my synthesis from the support data above, not copied from a source):
  ```css
  .shelf-row { display:flex; overflow-x:auto; scroll-snap-type:x proximity;
    overscroll-behavior-x:contain; scrollbar-width:none; scroll-padding-inline:16px 56px; }
  .shelf-row::-webkit-scrollbar { display:none; }           /* Safari < 18.2 */
  .shelf-tab { scroll-snap-align:start; scroll-margin-inline:16px 56px; flex:none; }
  .add-shelf { position:sticky; right:0; flex:none; }       /* last flex child, opaque bg */
  ```
  Simpler and more robust than sticky: take the pinned button out of the scroller entirely (`<div class="flex"><div class="scroller flex-1 min-w-0">…</div><button/></div>`). That avoids any sticky/mask interaction and keeps the button out of the snap and fade logic.
- Because of bugs 245722/262287, centre the active tab with container math rather than `el.scrollIntoView({ inline: "center", behavior: "smooth" })`: `row.scrollTo({ left: el.offsetLeft - (row.clientWidth - el.offsetWidth) / 2, behavior: "smooth" })`. `scrollIntoView` also scrolls every scrollable ancestor (vertical page jump) unless `block: "nearest"` is passed.
- A `mask-image` on the scroller also masks a sticky child inside it, so with an edge fade the pinned button must live outside the masked element (or the fade must be a separate overlay pseudo-element with `pointer-events: none`).
- `overscroll-behavior-x: contain` on the row does nothing in Safari (and Chrome < 144) when the row does not actually overflow, so a short shelf list can still trigger back-swipe/chained scroll there.
- Edge fades that appear only when there is more to scroll need either a scroll-driven animation (Chrome 115, Safari 26, Firefox 159 — see next section) or a JS `scroll` listener / IntersectionObserver sentinel as fallback.

### Gaps
- No source found describing an iOS Safari bug specific to `position: sticky; right: 0` inside an `overflow-x: auto` flex row; treat as untested rather than safe.
- I did not open WebKit bugs 245722 and 262287 directly; their current status (open/fixed in Safari 27.x) is unverified.
- No 2025–2026 article by Ahmad Shadeed, Una Kravets, Adam Argyle or Bramus on overflowing tab rows was fetched; the suggested blog sources are not represented.

## New CSS features and their support as of 2025–2026

### Takeaway
On phones today (iOS Safari 27.2, Chrome 157), `@starting-style`, same-document View Transitions, anchor positioning and scroll-driven animations are all shipped in both engines, but the last two only since iOS 26 (Sept 2025), so they need a fallback for iOS 18 and older. Scroll-state container queries, CSS carousel pseudo-elements and `interpolate-size` remain Chromium-only and are progressive enhancement only.

### Cited Findings
| Feature | Chrome | Safari / iOS | Firefox | Status |
|---|---|---|---|---|
| Scroll-driven animations (`animation-timeline`, `scroll()`, `view()`) | 115 (2023-07-18) | 26.0 (2025-09-15) | 159 (2026-10-27) | Baseline Newly available since 2026-10-27; Interop 2026 |
| Scroll-state container queries (`scrollable`, `stuck`, `snapped`) | 133 (2025-02-04) | no | no (bug 1931980) | Chromium-only |
| `scroll-state(scrolled: …)` | 144 (2026-01) per search summary | no | no | Chromium-only |
| `::scroll-button()`, `::scroll-marker`, `scroll-marker-group`, `:target-current` | 135 (2025-04-01) | no | no | Chromium-only |
| `scroll-target-group` | 140 | no | no | Chromium-only |
| Anchor positioning (`anchor-name`, `position-area`, `position-try-fallbacks`) | 125 / 129 / 128 | 26.0 | 147 (2026-01-13) | In all three engines since Jan 2026 (see conflict below) |
| Anchored container queries (`@container anchored(fallback)`) | 143 | no | no | Chromium-only |
| `interpolate-size` | 129 (2024-09-17) | Technology Preview only (bug 295132) | no (bug 1945962) | Limited availability |
| `@starting-style` | 117 | 17.5 (2024-05-13) | 129 | In all engines |
| `transition-behavior: allow-discrete` | 117 | 17.4 | 129 (flagged partial) | In all engines |
| View Transitions, same-document (`document.startViewTransition`, `view-transition-name`) | 111 | 18.0 | 144 (2025-10-14) | In all engines |
| View Transitions, cross-document (`@view-transition`) | 126 | 18.2 | preview only | Not in stable Firefox |
| `field-sizing` | 123 | 26.2 | 152 | In all engines |
| `animation-trigger` / `timeline-trigger` (scroll-triggered animations) | 146 | no | no | Chromium-only |

- Sources for the table rows, all read 2026-11-13: [BCD animation-timeline](https://github.com/mdn/browser-compat-data/blob/main/css/properties/animation-timeline.json); [BCD @container](https://github.com/mdn/browser-compat-data/blob/main/css/at-rules/container.json) (scroll-state and anchored queries); [BCD ::scroll-button](https://github.com/mdn/browser-compat-data/blob/main/css/selectors/scroll-button.json); [BCD ::scroll-marker](https://github.com/mdn/browser-compat-data/blob/main/css/selectors/scroll-marker.json); [BCD scroll-marker-group](https://github.com/mdn/browser-compat-data/blob/main/css/properties/scroll-marker-group.json); [BCD :target-current](https://github.com/mdn/browser-compat-data/blob/main/css/selectors/target-current.json); [BCD scroll-target-group](https://github.com/mdn/browser-compat-data/blob/main/css/properties/scroll-target-group.json); [BCD anchor-name](https://github.com/mdn/browser-compat-data/blob/main/css/properties/anchor-name.json); [BCD position-area](https://github.com/mdn/browser-compat-data/blob/main/css/properties/position-area.json); [BCD position-try-fallbacks](https://github.com/mdn/browser-compat-data/blob/main/css/properties/position-try-fallbacks.json); [BCD interpolate-size](https://github.com/mdn/browser-compat-data/blob/main/css/properties/interpolate-size.json); [BCD @starting-style](https://github.com/mdn/browser-compat-data/blob/main/css/at-rules/starting-style.json); [BCD transition-behavior](https://github.com/mdn/browser-compat-data/blob/main/css/properties/transition-behavior.json); [BCD view-transition-name](https://github.com/mdn/browser-compat-data/blob/main/css/properties/view-transition-name.json); [BCD @view-transition](https://github.com/mdn/browser-compat-data/blob/main/css/at-rules/view-transition.json); [BCD field-sizing](https://github.com/mdn/browser-compat-data/blob/main/css/properties/field-sizing.json); [BCD animation-trigger](https://github.com/mdn/browser-compat-data/blob/main/css/properties/animation-trigger.json)
- Scroll-driven animations: Baseline "Newly Available (since 2026-10-27)", expected Widely available 2029-04-27, included in Interop 2026. — [web-features explorer: scroll-driven-animations](https://web-platform-dx.github.io/web-features-explorer/features/scroll-driven-animations) (read 2026-11-13)
- Safari 26.0 shipped anchor positioning ("a new layout mechanism for anchoring one element to another on the web") with `position-try`, and scroll-driven animations including `animation-timeline: view()`. — [WebKit Features in Safari 26.0](https://webkit.org/blog/17333/webkit-features-in-safari-26-0/) (2025-09-15)
- Safari 26.2 added anchor-positioning `flip-x`/`flip-y` fallbacks, `position-visibility`, and `position-try` on pseudo-elements; also `document.activeViewTransition`, `sibling-index()`, `random()`, `field-sizing`. — [WebKit Features for Safari 26.2](https://webkit.org/blog/17640/webkit-features-for-safari-26-2/) (2025-12-12)
- Safari 26.5 release notes include four fixes improving scroll-driven animation reliability. — [Safari 26.5 release notes](https://developer.apple.com/documentation/safari-release-notes/safari-26_5-release-notes) (search summary, 2026-11-13; page not opened)
- Scroll-state queries shipped in Chrome 133 for `stuck`, `snapped`, `scrollable`. — [Chrome blog: CSS scroll-state()](https://developer.chrome.com/blog/css-scroll-state-queries) (publication date not captured); Firefox and Safari unsupported — [web-features explorer: container-scroll-state-queries](https://web-platform-dx.github.io/web-features-explorer/features/container-scroll-state-queries) (search summary 2026-11-13)
- CSS carousels (`::scroll-button()`, `::scroll-marker`): Chrome 135 / Edge 135; "Firefox: not supported, Safari: not supported". — [Chrome blog: Carousels with CSS](https://developer.chrome.com/blog/carousels-with-css) (2025-03-20)
- `interpolate-size`: Baseline "Limited availability"; Chrome/Edge 129 only; WebKit position "support" (bug 295132), Mozilla position "positive" (bug 1945962). — [web-features explorer: interpolate-size](https://web-platform-dx.github.io/web-features-explorer/features/interpolate-size) (read 2026-11-13)
- Conflict on anchor positioning: the web-features explorer page lists the feature as "Limited availability", first supported in Chrome 157 (2026-11-03) and Safari 27 (2026-09-14), "blocked since November 2026 by Firefox", in Interop 2025 and 2026 — [web-features explorer: anchor-positioning](https://web-platform-dx.github.io/web-features-explorer/features/anchor-positioning) (read 2026-11-13); contradicted by BCD's per-property data showing `anchor-name` in Chrome 125 / Safari 26 / Firefox 147 — [BCD anchor-name](https://github.com/mdn/browser-compat-data/blob/main/css/properties/anchor-name.json).

### Inferences
- The anchor-positioning conflict is most likely a grouping effect: the web-features "anchor-positioning" feature probably now includes a newer sub-feature that only Chrome 157 and Safari 27 implement, which pushes the group's first-supported version forward. I did not confirm which sub-feature. The core properties (`anchor-name`, `position-area`, `position-try-fallbacks`) are usable on Chrome 125+/129+, iOS 26+, Firefox 147+.
- Safe on phones without a fallback (old enough in both engines): `@starting-style` + `transition-behavior` (iOS 17.5+), same-document View Transitions (iOS 18+), `scrollbar-width` (iOS 18.2+).
- Usable with a fallback for iOS 18 and earlier: anchor positioning, scroll-driven animations. Guard with `@supports (animation-timeline: scroll())` / `@supports (anchor-name: --a)`.
- Enhancement only, Android Chrome gets it and iOS never sees it: `@container scroll-state(...)` (e.g. show an edge fade or shadow on the pinned button only when `scrollable: right`), `::scroll-button()` / `::scroll-marker`, `interpolate-size`, `scroll-initial-target`.
- For this app the Radix/Floating-UI positioning already in use is the cross-version answer for popover placement; CSS anchor positioning is not needed.

### Gaps
- The share of the app's iOS users still on iOS 18 or older is unknown; that decides how much the iOS 26+ features can be relied on.
- `scroll-state(scrolled)` Chrome 144 comes from a search summary of a third-party guide, not a primary source I opened.
- Interop 2026 focus-area list was not fetched directly; Interop membership is cited only where the web-features explorer states it.

## The HTML Popover API, `<dialog>`, and invoker commands

### Takeaway
`popover` (auto/manual) with `popovertarget` is in every engine (Chrome 114, Safari 17, Firefox 125) and gives top-layer rendering plus light dismiss with no JS; `command`/`commandfor` became Baseline Newly available on 2025-12-12 (Safari 26.2). `<dialog closedby>` and `popover="hint"` are still missing from stable Safari (BCD lists them for Safari 27.3, which is beta), so they need a fallback on iOS.

### Cited Findings
- `popover` attribute and `popovertarget`: Chrome 114, Safari 17, Firefox 125. — [BCD global_attributes](https://github.com/mdn/browser-compat-data/blob/main/html/global_attributes.json), [BCD button](https://github.com/mdn/browser-compat-data/blob/main/html/elements/button.json) (read 2026-11-13)
- `popover="hint"`: Chrome 151 (2026-07-28) for the current spec, with 133–150 flagged partial ("Implements an older version of the specification with inconsistent behaviors", crbug 499019927); Firefox 153 (149–152 partial); Safari 27.3 (beta, unreleased). — [BCD global_attributes](https://github.com/mdn/browser-compat-data/blob/main/html/global_attributes.json) (read 2026-11-13)
- `popover="hint"` Baseline: "Limited availability", blocked since July 2026 by Safari; in Interop 2026 under the dialogs and popovers focus area. — [web-features explorer: popover-hint](https://web-platform-dx.github.io/web-features-explorer/features/popover-hint) (read 2026-11-13)
- `<dialog>` element: Chrome 37, Safari 15.4, Firefox 98. `closedby` attribute: Chrome 134 (2025-03-04), Firefox 141, Safari 27.3 (beta). — [BCD dialog](https://github.com/mdn/browser-compat-data/blob/main/html/elements/dialog.json) (read 2026-11-13)
- `closedby`: Baseline availability "blocked since July 2025 by Safari", WebKit bug 284592, position "support", included in Interop 2026. — [web-features explorer: dialog-closedby](https://web-platform-dx.github.io/web-features-explorer/features/dialog-closedby) (search summary 2026-11-13). A `dialog-closedby-polyfill` package exists. — [dialog-closedby-polyfill](https://socket.dev/npm/package/dialog-closedby-polyfill) (search summary)
- Invoker commands (`command` / `commandfor`): Chrome 135 (2025-04-01), Firefox 144 (2025-10-14), Safari 26.2 (2025-12-12); Baseline Newly available since 2025-12-12, Widely available expected 2028-06-12. — [web-features explorer: invoker-commands](https://web-platform-dx.github.io/web-features-explorer/features/invoker-commands) (read 2026-11-13)
- Safari 26.2: "you can use `command` and `commandfor` attributes in HTML to control popovers and dialogs"; values include `show-popover`, `hide-popover`, `toggle-popover`. — [WebKit Features for Safari 26.2](https://webkit.org/blog/17640/webkit-features-for-safari-26-2/) (2025-12-12)
- Safari 26.0 added the `toggle` event on `<dialog>`. — [WebKit Features in Safari 26.0](https://webkit.org/blog/17333/webkit-features-in-safari-26-0/) (2025-09-15)
- Popover states: `auto` — "you can hide the popover by clicking outside it" and "Usually, only one `auto` popover can be shown at a time"; `manual` — "cannot be 'light dismissed'" and multiple can be shown; `hint` — light-dismissable, "do not close `auto` popovers when they are displayed, but will close other `hint` popovers". — [MDN: Using the Popover API](https://developer.mozilla.org/en-US/docs/Web/API/Popover_API/Using) (last modified 2026-10-20)
- A shown popover "is put into the top layer so it will sit on top of all other page content"; a `popovertarget`/`commandfor` invoker becomes the popover's implicit anchor so `position-area: top` works with no anchor name; entry/exit animation uses `@starting-style`, `transition-behavior: allow-discrete`, and `overlay` in the transition list. — [MDN: Using the Popover API](https://developer.mozilla.org/en-US/docs/Web/API/Popover_API/Using) (last modified 2026-10-20)
- Auto popovers are dismissed by a successful `showModal()` on another element. — [MDN: Using the Popover API](https://developer.mozilla.org/en-US/docs/Web/API/Popover_API/Using) (last modified 2026-10-20)

### Inferences
- Compared with Radix: a native `popover="auto"` gives light dismiss, Esc/back handling and top-layer stacking for free and never sets `pointer-events: none` on the body or locks scroll, so it cannot produce the "blocks the whole page" behaviour. What it does not give is collision-aware positioning on iOS 18 and older (needs anchor positioning, iOS 26+), menu keyboard roving focus, or typeahead. Radix non-modal Popover gives the same non-blocking behaviour with positioning that works on every iOS version.
- The `overlay` transition property is, to my knowledge, Chromium-only, so popover exit animations degrade to an instant hide elsewhere; I did not fetch support data for it.
- For a "light-dismiss dialog" on iOS today, do not depend on `closedby="any"`; use a click handler on the backdrop or the polyfill.
- React 18 note: `popover` / `popovertarget` / `commandfor` are passed through as unknown lowercase attributes; I did not verify typing or camelCase prop support for React 18 versus 19.

### Gaps
- The MDN page does not state in so many words that popovers leave the rest of the page interactive while `showModal()` makes it inert; that comparison is standard platform behaviour but is uncited here.
- No source fetched on whether tapping outside an `auto` popover on iOS also activates the element under the finger (click-through) or only dismisses.
- Safari 27.3 has no release date in BCD; whether `closedby` and `popover="hint"` actually ship in it is unconfirmed (BCD entries for beta versions can change).

## Radix UI specifics: modality, scroll lock, and what opens a DropdownMenu

### Takeaway
Radix `DropdownMenu` defaults to `modal = true` and its trigger opens on `pointerdown` for every pointer type including touch, which is exactly the combination that produces "opens while I'm scrolling, then blocks the page". Radix `Popover` defaults to `modal = false` and opens on `click`, so swapping DropdownMenu for a non-modal Popover (or setting `modal={false}` and moving the open to a click handler) is the code-level fix.

### Cited Findings
- DropdownMenu trigger source (main branch): `onPointerDown={composeEventHandlers(props.onPointerDown, (event) => { if (!disabled && event.button === 0 && event.ctrlKey === false) { context.onOpenToggle(); if (!context.open) event.preventDefault(); } })}`. There is no `pointerType` check. — [radix-ui/primitives dropdown-menu.tsx](https://github.com/radix-ui/primitives/blob/main/packages/react/dropdown-menu/src/dropdown-menu.tsx) (read 2026-11-13)
- Radix `Select` trigger, by contrast, only opens on pointerdown for mouse: `event.pointerType === 'mouse'`, with the comment "also not for touch devices because that would open the menu on scroll. (pen devices behave as touch on iOS)", and opens on `click` "when using a touch or pen device". — [radix-ui/primitives select.tsx](https://github.com/radix-ui/primitives/blob/main/packages/react/select/src/select.tsx) (read 2026-11-13)
- DropdownMenu root: `modal = true` by default and passed to `MenuPrimitive.Root`. — [radix-ui/primitives dropdown-menu.tsx](https://github.com/radix-ui/primitives/blob/main/packages/react/dropdown-menu/src/dropdown-menu.tsx); docs table lists `modal` boolean default `true` with no description — [Radix DropdownMenu docs](https://www.radix-ui.com/primitives/docs/components/dropdown-menu) (read 2026-11-13)
- Modal menu content sets `hideOthers(...)` (aria-hide everything else), `trapFocus={context.open}`, `disableOutsidePointerEvents={context.open}`, `disableOutsideScroll`; non-modal sets `trapFocus={false}`, `disableOutsidePointerEvents={false}`, `disableOutsideScroll={false}`. Scroll lock is `const ScrollLockWrapper = disableOutsideScroll ? RemoveScroll : React.Fragment` with `RemoveScroll` from `react-remove-scroll`. — [radix-ui/primitives menu.tsx](https://github.com/radix-ui/primitives/blob/main/packages/react/menu/src/menu.tsx) (read 2026-11-13)
- `disableOutsidePointerEvents` is implemented by setting `ownerDocument.body.style.pointerEvents = 'none'` while any such layer is open and restoring the original value afterwards; the source documents the consequence: "hover/focus/click interactions will be disabled on elements outside the `DismissableLayer`. Users will need to click twice on outside elements". A code comment references issue 3645, where the body could be left at `pointer-events: none` when layers overlap. — [radix-ui/primitives dismissable-layer.tsx](https://github.com/radix-ui/primitives/blob/main/packages/react/dismissable-layer/src/dismissable-layer.tsx) (read 2026-11-13)
- DismissableLayer comments say that on touch devices it waits for the `click` event before dispatching pointer-down-outside, citing the browser delay between touch end and click, and it removes the listener if the click never arrives (e.g. the gesture was a scroll). — [radix-ui/primitives dismissable-layer.tsx](https://github.com/radix-ui/primitives/blob/main/packages/react/dismissable-layer/src/dismissable-layer.tsx) (read 2026-11-13)
- Popover: root `modal = false` by default; trigger opens with `onClick={composeEventHandlers(props.onClick, context.onOpenToggle)}`; only the modal branch wraps content in `RemoveScroll` with `trapFocus` and `disableOutsidePointerEvents`. — [radix-ui/primitives popover.tsx](https://github.com/radix-ui/primitives/blob/main/packages/react/popover/src/popover.tsx) (read 2026-11-13); docs list `modal` default `false` and an optional `Popover.Anchor` part, plus `--radix-popover-content-available-height/width` variables — [Radix Popover docs](https://www.radix-ui.com/primitives/docs/components/popover) (read 2026-11-13)
- Dialog: root `modal = true`; modal content uses `hideOthers`, `trapFocus`, `disableOutsidePointerEvents`, and the overlay wraps in `RemoveScroll` with `allowPinchZoom`; non-modal sets `trapFocus={false}` and `disableOutsidePointerEvents={false}`. — [radix-ui/primitives dialog.tsx](https://github.com/radix-ui/primitives/blob/main/packages/react/dialog/src/dialog.tsx) (read 2026-11-13)
- ContextMenu trigger: sets `style={{ WebkitTouchCallout: 'none' }}` ("prevent iOS context menu from appearing"); for touch or pen it starts `window.setTimeout(() => handleOpen(event), 700)` on pointerdown and clears it on pointermove, pointercancel (and the native `contextmenu` event, "because some platforms already support long press to trigger a `contextmenu` event"). — [radix-ui/primitives context-menu.tsx](https://github.com/radix-ui/primitives/blob/main/packages/react/context-menu/src/context-menu.tsx) (read 2026-11-13)
- Community report of the scroll problem: a 2024-09-05 discussion says starting a scroll gesture on a Radix Select trigger opens it on phones and that the poster believes DropdownMenu has the same problem; no maintainer reply. The accepted self-answer is controlled state plus `onClick={() => setIsOpen(!isOpen)}` and `onPointerDownCapture={(e) => e.preventDefault()}` on the trigger. — [radix-ui/primitives discussion 3104](https://github.com/radix-ui/primitives/discussions/3104) (2024-09-05)
- `modal={false}` on the root is the commonly reported fix for the page staying non-interactive after a shadcn Dialog/Sheet/DropdownMenu/Popover closes. — [dev.to: fixing page freeze after closing a shadcn/ui Dialog…](https://dev.to/allename_dev/fixing-page-freeze-after-closing-a-shadcnui-dialog-sheet-dropdownmenu-and-popover-in-react-5ejp) (search summary 2026-11-13; date not captured)
- Latest unified `radix-ui` package on npm: 1.8.1, published 2026-10-12, with release candidates dated 2026-10-13/14, so Radix Primitives is still being released. — [npm registry: radix-ui](https://registry.npmjs.org/radix-ui) (read 2026-11-13)

### Inferences
- Why the card menu fires during a scroll: `pointerdown` is dispatched at finger contact, before the browser has decided whether the gesture is a tap or a pan. DropdownMenu toggles open at that moment for touch pointers. Because it is modal, it then sets `body { pointer-events: none }` and mounts `RemoveScroll`, so the page neither scrolls nor responds until dismissed, and the first outside tap is consumed by dismissal.
- Three fixes, in order of how cleanly they solve both symptoms:
  1. Replace the card's DropdownMenu with a Radix `Popover` (click-triggered, non-modal by default) or open a sheet from the card's `onClick`. `click` is not fired for a gesture the browser turned into a scroll.
  2. Keep DropdownMenu but make it controlled and non-modal: `<DropdownMenu open={open} onOpenChange={setOpen} modal={false}>` and on the trigger `onPointerDown={(e) => e.preventDefault()}` plus `onClick={() => setOpen((o) => !o)}`. In Radix's `composeEventHandlers` the internal handler is skipped when the user handler calls `preventDefault()`; the discussion's `onPointerDownCapture` variant relies on the same check. Keyboard opening still works through the untouched `onKeyDown`.
  3. Minimum change: `modal={false}` only. The menu can still open at touch-down during a scroll, but the page keeps scrolling and stays interactive.
- With a non-modal layer, an outside tap both dismisses the layer and activates whatever is under the finger (that is the point of "users will need to click twice" not applying). If a tap on another card should only dismiss, handle it in `onPointerDownOutside`/`onInteractOutside` or ignore card taps while a popover is open.
- A non-modal Radix menu/popover stays anchored to its trigger while the page scrolls; if it should close on scroll, add a one-shot `scroll` listener that calls `setOpen(false)`.
- The repo pins `@radix-ui/react-dropdown-menu ^2.1.15`; I read `main`, not the 2.1.15 tag. The pointerdown trigger and `modal = true` default are long-standing, but the deferred-click dismissal logic and the issue-3645 fix may be newer than the installed version.

### Gaps
- I could not locate a canonical radix-ui/primitives issue (number and status) specifically titled for DropdownMenu opening during touch scroll; only discussion 3104 and a Radix Themes Select report (issue 454) surfaced.
- Radix docs give no prose description for `modal`; the behaviour described above comes from source, not documentation.
- Whether `react-remove-scroll` on iOS blocks touch scrolling inside nested scrollable children of the menu was not researched.

## Bottom sheets / drawers in React in 2025–2026

### Takeaway
Vaul is officially unmaintained (last release 1.1.2, 2024-12-14); shadcn/ui's current Drawer docs say it "now uses Base UI instead of Vaul", and Base UI's `Drawer` (package `@base-ui/react`, v1.9.0 on 2026-10-09) is the actively maintained option with snap points, a three-way `modal` prop and a virtual-keyboard helper. For a React 18 + Radix app that wants no new dependency, a non-modal Radix Dialog styled as a bottom sheet is the fallback.

### Cited Findings
- Vaul README: "This repo is unmaintained. I might come back to it at some point, but not in the near future. This was and always will be a hobby project and I simply don't have the time or will to work on it right now." — [emilkowalski/vaul README](https://github.com/emilkowalski/vaul) (read 2026-11-13)
- Vaul's latest npm version is 1.1.2, published 2024-12-14. — [npm registry: vaul](https://registry.npmjs.org/vaul) (read 2026-11-13)
- shadcn/ui: "The drawer component now uses Base UI instead of Vaul." Migration: `direction` becomes `swipeDirection` (`down` for `bottom`); `asChild` becomes the `render` prop; `activeSnapPoint`/`setActiveSnapPoint` become `snapPoint`/`onSnapPointChange`; `snapToSequentialPoint` becomes `snapToSequentialPoints`; `dismissible={false}` becomes `disablePointerDismissal`; `handleOnly`, `repositionInputs` and `shouldScaleBackground` "do not have one-to-one replacements". — [shadcn/ui Drawer (Base UI)](https://ui.shadcn.com/docs/components/base/drawer) (read 2026-11-13; page shows no date)
- Base UI Drawer `modal` prop: `true` (default) traps focus, locks page scroll and blocks outside pointer interaction; `false` lets users interact with the rest of the page; `'trap-focus'` keeps focus inside but leaves page scroll and outside pointer interaction enabled. `disablePointerDismissal`: "Whether to prevent the drawer from closing on outside presses." — [Base UI Drawer](https://base-ui.com/react/components/drawer) (v1.9.0, read 2026-11-13)
- Base UI Drawer snap points: `snapPoints` on `Drawer.Root`; numbers 0–1 are fractions of viewport height, numbers above 1 are pixels, strings accept `px`/`rem`; `snapToSequentialPoints` disables velocity-based skipping; `swipeDirection` default `'down'`. — [Base UI Drawer](https://base-ui.com/react/components/drawer) (v1.9.0, read 2026-11-13)
- Base UI `Drawer.VirtualKeyboardProvider` provides "keyboard-aware focus and scroll handling for bottom-sheet drawers with form fields" and exposes a `--drawer-keyboard-inset` CSS variable. — [Base UI Drawer](https://base-ui.com/react/components/drawer) (v1.9.0, read 2026-11-13)
- `@base-ui/react` 1.0.0 was published 2025-12-11 and 1.9.0 on 2026-10-09. — [npm registry: @base-ui/react](https://registry.npmjs.org/@base-ui/react) (read 2026-11-13)
- Community ports of Vaul onto Base UI exist (`vaul-base`, `base-vaul`). — [vaul-base on npm](https://npmjs.com/package/vaul-base) (search summary 2026-11-13)
- `react-aria-components` latest is 1.22.1, published 2026-10-09 (actively released). — [npm registry: react-aria-components](https://registry.npmjs.org/react-aria-components) (read 2026-11-13)

### Inferences
- Recommended now: Base UI Drawer for anything needing drag-to-dismiss and snap points; it coexists with Radix (separate package, `render` prop instead of `asChild`). The shadcn CLI's Base UI drawer variant is the least-effort route if the project's shadcn setup can pull Base UI components; this project's shadcn components are Radix-based, so the generated file would need the Base UI dependency added.
- No-new-dependency option: Radix `Dialog` with `modal={false}` positioned `fixed inset-x-0 bottom-0`, animated with `data-[state]` classes. It gives focus management and Esc/outside dismissal but no drag gesture or snap points.
- For the card action (Info / Read), a small non-modal sheet or popover is enough and snap points are unnecessary; for the "all shelves" picker a modal sheet is appropriate because it contains a text field and a list.
- Native route: `<dialog>` + `showModal()` styled as a sheet works in all current browsers, but light dismiss (`closedby="any"`) is missing in stable Safari, and swipe-to-dismiss must be hand-built (a scroll-snap container trick or pointer handlers).

### Gaps
- React Aria's sheet/tray story (whether `react-aria-components` ships a draggable bottom sheet with snap points) was not researched; only its release cadence is confirmed.
- Base UI's minimum React version (React 18 compatibility) was not verified on the page fetched; check `peerDependencies` before adopting.
- No independent 2026 comparison article (bundle size, iOS drag quality) was found or fetched; the recommendation rests on maintenance status and documented API only.

## Tap-vs-scroll disambiguation on the web, and long-press

### Takeaway
Use `click` (not `pointerdown`) to trigger card actions: the browser withholds `click` when it takes over the gesture for scrolling and signals that with `pointercancel`, and iOS WebKit also suppresses the click for a tap that stops a momentum scroll. Long-press cannot rely on `contextmenu` on iOS Safari; it needs a pointer timer (Radix uses 700 ms) cancelled on move/cancel, plus `-webkit-touch-callout: none` and `-webkit-user-select: none`.

### Cited Findings
- "An application using Pointer events will receive a `pointercancel` event when the browser starts handling a touch gesture." — [MDN: touch-action](https://developer.mozilla.org/en-US/docs/Web/CSS/touch-action) (last modified 2026-04-20)
- `touch-action: manipulation`: "Enable panning and pinch zoom gestures, but disable additional non-standard gestures such as double-tap to zoom. Disabling double-tap to zoom removes the need for browsers to delay the generation of click events when the user taps the screen. This is an alias for 'pan-x pan-y pinch-zoom'". `pan-x` / `pan-y`: enable single-finger horizontal / vertical panning only. — [MDN: touch-action](https://developer.mozilla.org/en-US/docs/Web/CSS/touch-action) (last modified 2026-04-20)
- "When a gesture is started, the browser intersects the `touch-action` values of the touched element and its ancestors, up to the one that implements the gesture (in other words, the first containing scrolling element)"; changes after the gesture starts have no effect on that gesture. — [MDN: touch-action](https://developer.mozilla.org/en-US/docs/Web/CSS/touch-action) (last modified 2026-04-20)
- `touch-action` support: Chrome 36, Safari 13 (iOS 9.3 for `auto`/`manipulation`), Firefox 52. `pointercancel`: Chrome 55, Safari 13, Firefox 59 (Android 79). — [BCD touch-action](https://github.com/mdn/browser-compat-data/blob/main/css/properties/touch-action.json), [BCD Element.json](https://github.com/mdn/browser-compat-data/blob/main/api/Element.json) (read 2026-11-13)
- iOS: WebKit layout tests assert that the page "should not observe any click events" when the user taps to interrupt momentum scrolling, for both the main frame and overflow scrollers. — [WebKit test: click-events-during-momentum-scroll-in-overflow](https://webkit.googlesource.com/WebKit/+/43711d90c99db109e366d04cd30de99d008948e6/LayoutTests/fast/scrolling/ios/click-events-during-momentum-scroll-in-overflow.html) (search summary 2026-11-13; date not captured)
- WebKit bug 174300 is titled "Ignore touch events that interrupt platform-driven momentum scrolling" and notes users tap during momentum scrolling to stop deceleration, causing unwanted taps. — [WebKit bug 174300](https://bugs.webkit.org/show_bug.cgi?id=174300) (search summary 2026-11-13)
- Gecko uses a velocity threshold (`apz.fling_stop_on_tap_threshold`): above it "a tap on the screen will stop the fling without dispatching a click to content"; below it a click is still dispatched. — [Mozilla bug 1022956](https://bugzilla.mozilla.org/show_bug.cgi?id=1022956) (search summary 2026-11-13)
- Headless UI fixed scroll gestures being treated as outside clicks by counting a touch as a tap only if the finger moved less than about 30px. — [tailwindlabs/headlessui PR 3266](https://github.com/tailwindlabs/headlessui/pull/3266) (search summary 2026-11-13)
- `scrollend` event: Chrome 114, Firefox 109, Safari 26.2 (2025-12-12). — [BCD Element.json](https://github.com/mdn/browser-compat-data/blob/main/api/Element.json) (read 2026-11-13); Safari 26.2 describes it as firing "once when scrolling definitively completes" — [WebKit Features for Safari 26.2](https://webkit.org/blog/17640/webkit-features-for-safari-26-2/) (2025-12-12)
- `scrollend` fires when the browser has stopped animating the scroll, when the user releases their touch, and when snap or `scrollTo()` completes; it does not fire when no position change occurred. Fallback from the article: `if ('onscrollend' in window) { document.onscrollend = callback } else { document.onscroll = event => { clearTimeout(window.scrollEndTimer); window.scrollEndTimer = setTimeout(callback, 100) } }`, which the article notes behaves like "scroll paused". — [Chrome blog: scrollend, a new JavaScript event](https://developer.chrome.com/blog/scrollend-a-new-javascript-event) (publication date not captured)
- `contextmenu` event: BCD lists Safari on iOS as `false` (not supported) while Chrome Android mirrors desktop support. — [BCD Element.json](https://github.com/mdn/browser-compat-data/blob/main/api/Element.json) (read 2026-11-13). WebKit bug 213953 states only WebKit/Safari on iOS does not allow contextmenu events. — [WebKit bug 213953](https://bugs.webkit.org/show_bug.cgi?id=213953) (search summary 2026-11-13)
- `-webkit-touch-callout`: supported only by Safari on iOS (since 2); not in Chrome or Firefox. — [BCD -webkit-touch-callout](https://github.com/mdn/browser-compat-data/blob/main/css/properties/-webkit-touch-callout.json) (read 2026-11-13)
- An Apple Developer Forums thread reports "-webkit-touch-callout: none; not working in Safari on iOS 26.1". — [Apple Developer Forums thread 808606](https://developer.apple.com/forums/thread/808606) (search summary 2026-11-13; single user report, unverified)
- `user-select`: Safari on iOS still requires the `-webkit-` prefix; unprefixed support is listed for Safari 27.3 (beta, desktop entry). — [BCD user-select](https://github.com/mdn/browser-compat-data/blob/main/css/properties/user-select.json) (read 2026-11-13)
- Radix's own long-press implementation: 700 ms timer started on touch/pen pointerdown, cleared on pointermove, pointercancel, pointerup and on a native `contextmenu` event; `WebkitTouchCallout: 'none'` on the trigger. — [radix-ui/primitives context-menu.tsx](https://github.com/radix-ui/primitives/blob/main/packages/react/context-menu/src/context-menu.tsx) (read 2026-11-13)

### Inferences
- Rule of thumb that follows from the findings: anything that opens UI from a scrollable surface should listen to `click`. `pointerdown` is "finger touched", not "user tapped". This is the root difference between Radix DropdownMenu (pointerdown) and Radix Popover (click).
- Belt-and-braces guard for the tap that lands during or just after a scroll (Android Chrome and Firefox may still deliver a click when the fling is slow): record the last scroll time in a ref and ignore clicks within ~100–150 ms of it.
  ```ts
  const lastScroll = useRef(0);
  // on the scroll container (or window): onScroll={() => { lastScroll.current = performance.now(); }}
  const onCardClick = (e) => { if (performance.now() - lastScroll.current < 150) return; openActions(); };
  ```
  With `scrollend` (Chrome 114+, iOS 26.2+) the flag can instead be cleared on `scrollend`, with the 100 ms timeout fallback from the Chrome article for older iOS. The 150 ms figure is my choice, not from a source.
- If custom pointer handling is ever needed (e.g. long-press), track start coordinates and cancel when movement exceeds a slop of roughly 10 px, and always cancel on `pointercancel`. The 10 px figure is a common convention, uncited here; Headless UI's 30 px is the only sourced threshold.
- `touch-action: manipulation` on cards and tabs removes any double-tap-zoom click delay; `touch-action: pan-x` on the tab row and `pan-y` on the card grid would stop diagonal drags from scrolling the other axis, but because values intersect up the ancestor chain only to the nearest scroller, `pan-x` on the tab row blocks starting a vertical page scroll from the row. Prefer leaving the row at `auto`/`manipulation`.
- Long-press as the only route to card actions is risky on iOS: no `contextmenu`, text-selection and link-preview callouts compete, and one 2025 report says the callout suppression regressed on iOS 26.1. Offer long-press as a shortcut only, with a visible affordance (a "more" button or tap-to-open sheet) as the primary path. Radix's 700 ms timer is longer than the platform default feel; I have no sourced figure for the iOS/Android native long-press duration.
- The Radix long-press timer clears on any `pointermove`, with no slop, so slight finger jitter can cancel it; a custom implementation should allow a few pixels.

### Gaps
- No primary source fetched for the exact touch slop distances or tap timeouts used by Chrome Android or iOS Safari, nor for the Pointer Events spec text on click suppression after `pointercancel`.
- Chrome Android's behaviour for a tap that stops a fling (whether a click is dispatched) was not confirmed by a source; only WebKit and Gecko evidence was found.
- WebKit bug pages and the Apple forum thread were not opened directly; details come from search summaries.

## Search/filter-in-a-sheet, and on-screen-keyboard / visual viewport pitfalls on iOS

### Takeaway
On both iOS Safari and Chrome Android 108+ the on-screen keyboard resizes only the visual viewport, so `position: fixed; bottom: 0` sheets and `vh`/`dvh` sizes do not move out of the keyboard's way; a sheet containing a search field must be sized from `window.visualViewport` (or use a library helper such as Base UI's `Drawer.VirtualKeyboardProvider`). `interactive-widget=resizes-content` fixes this declaratively only in Chromium.

### Cited Findings
- "Chrome on Android will no longer resize the Layout Viewport, and instead resize only the Visual Viewport" (Chrome 108+), matching Safari on iOS. In such browsers "the computed values for viewport-relative units remain the same" and fixed elements "remain in place and can be obscured by the OSK". — [Chrome blog: viewport resize behavior](https://developer.chrome.com/blog/viewport-resize-behavior) (article states Chrome 108 ships November 2022)
- `interactive-widget` viewport-meta values: `resizes-visual` (default), `resizes-content` (resize both viewports, the pre-108 Android behaviour), `overlays-content` (resize nothing). "This meta tag extension is only supported by Chrome 108 and up at the time of writing", and not by Chrome on iOS, which uses WebKit. — [Chrome blog: viewport resize behavior](https://developer.chrome.com/blog/viewport-resize-behavior) (2022)
- A WebKit bug requests an iOS equivalent of `interactive-widget=resizes-content`; a later community write-up says iOS Safari does not consistently honour it. — [WebKit bug 230225](https://bugs.webkit.org/show_bug.cgi?id=230225), [CSSWG issue 10464](https://github.com/w3c/csswg-drafts/issues/10464) (search summaries 2026-11-13; unverified current status)
- Dynamic viewport units (`dvh`, `svh`, `lvh`): Chrome 108, Safari 15.4, Firefox 101. — [BCD length](https://github.com/mdn/browser-compat-data/blob/main/css/types/length.json) (read 2026-11-13)
- Conflicting community claims on whether `dvh` reacts to the keyboard: one write-up says the on-screen keyboard on Android Chrome and iOS Safari does not move the dynamic viewport — [dev.to: Why CSS dvh ignores the mobile keyboard](https://dev.to/rl0425/why-css-dvh-ignores-the-mobile-keyboard-and-how-to-fix-it-31ao); another presents `dvh` as a keyboard-overlap fix — [Dev Genius: Fix mobile keyboard overlap with dvh](https://blog.devgenius.io/fix-mobile-keyboard-overlap-with-visualviewport-dac83e90406b) (both search summaries, undated).
- `VisualViewport` API: Chrome 61, Safari 13, Firefox 91 (Android 68). `VirtualKeyboard` API: Chrome 94 only; Safari and Firefox no. — [BCD VisualViewport](https://github.com/mdn/browser-compat-data/blob/main/api/VisualViewport.json), [BCD VirtualKeyboard](https://github.com/mdn/browser-compat-data/blob/main/api/VirtualKeyboard.json) (read 2026-11-13)
- On iOS the keyboard fires `resize` and `scroll` on `visualViewport` while `window` `resize` does not fire. — [dev.to: Fix mobile keyboard overlap with VisualViewport](https://dev.to/franciscomoretti/fix-mobile-keyboard-overlap-with-visualviewport-3a4a) (search summary, undated community post)
- Base UI ships a purpose-built helper: `Drawer.VirtualKeyboardProvider`, "keyboard-aware focus and scroll handling for bottom-sheet drawers with form fields", exposing `--drawer-keyboard-inset`. — [Base UI Drawer](https://base-ui.com/react/components/drawer) (v1.9.0, read 2026-11-13)
- Vaul's `repositionInputs` (its keyboard handling) has no one-to-one replacement in the Base UI-based shadcn Drawer. — [shadcn/ui Drawer (Base UI)](https://ui.shadcn.com/docs/components/base/drawer) (read 2026-11-13)
- `cmdk` latest is 1.1.1, published 2025-03-14 (no release since). — [npm registry: cmdk](https://registry.npmjs.org/cmdk) (read 2026-11-13)
- `field-sizing: content` (inputs that shrink-wrap) reached Safari in 26.2. — [WebKit Features for Safari 26.2](https://webkit.org/blog/17640/webkit-features-for-safari-26-2/) (2025-12-12)

### Inferences
- The Chrome article (primary source) settles the `dvh` conflict for the default configuration: viewport-relative units do not change when the keyboard opens in resize-visual browsers, so `dvh` handles the collapsing URL bar, not the keyboard.
- Cross-browser sheet sizing pattern (my synthesis): keep the sheet `position: fixed; bottom: 0`, and set a CSS variable from `visualViewport`:
  ```ts
  const vv = window.visualViewport;
  const sync = () => document.documentElement.style.setProperty(
    "--kb", `${Math.max(0, window.innerHeight - vv.height - vv.offsetTop)}px`);
  vv.addEventListener("resize", sync); vv.addEventListener("scroll", sync);
  ```
  then `max-height: calc(100dvh - var(--kb, 0px) - 24px); padding-bottom: var(--kb, 0px)`. Adding `interactive-widget=resizes-content` to the viewport meta makes Android Chrome behave without JS, and iOS ignores it.
- For an "all shelves" picker, putting the search input at the top of the sheet and the list below it means the keyboard covers only list rows, never the field; this avoids most iOS focus-scroll jumps. Do not auto-focus the input on open on iOS: it summons the keyboard immediately and iOS may scroll the page behind a fixed sheet. With only a handful of shelves, a plain list with no search field sidesteps the keyboard entirely.
- Inputs with a font size under 16px trigger iOS Safari's focus zoom; keep the filter field at 16px or more. This is well-known behaviour but uncited here.
- `cmdk` (already installed, `^1.1.1`) inside a Radix Dialog or Base UI Drawer is the shadcn "Command in a sheet" route; cmdk has had no release since March 2025, so treat it as stable but slow-moving. A filtered list of shelf names is also trivial to hand-roll with `Array.filter` and avoids cmdk's own focus and scroll handling.

### Gaps
- BCD has no sub-entry for the `interactive-widget` viewport key, so Safari/Firefox support could not be confirmed from compat data; current WebKit status (bug 230225) was not opened.
- No dated primary source was found for known cmdk-inside-Vaul/Drawer bugs on iOS (focus loss, keyboard jump); none are reported here.
- Whether iOS 26/27 changed keyboard/visual-viewport behaviour (e.g. with the new Safari toolbar design) was not found in the Safari 26.0 or 26.2 feature posts.
