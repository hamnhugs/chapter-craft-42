# Accidental taps on cards in a scrolling mobile list, and what a card tap should do (modality guidance)

Research date: 2026-11-13. Reading notes for the report writer:

- "NORMATIVE" marks text of a standard's success criterion. "INFORMATIVE" marks the W3C Understanding documents (official, but explanatory and not binding). "PLATFORM GUIDELINE" marks Apple HIG / Material. "COMMENTARY" marks NN/g, Baymard, UXmatters and similar.
- Pages were read through a fetch tool that summarises and limits verbatim quotes to short fragments. Quoted strings below are as returned by that tool; long criterion texts were returned in two fragments and are joined here. Verify exact wording against the URL before quoting in a published report.
- Dates are the publication/updated dates shown on each page at fetch time.
- Material Design 3 pages (m3.material.io) could not be read (JavaScript-rendered, body empty). Material findings below come from search snippets of material.io / Material 2 pages and are flagged as such.

## 1. What do WCAG 2.2 SC 2.5.2, 2.5.8, 2.5.7 and 2.5.1 require, and how do they apply to cards in a scroll container?

### Takeaway
WCAG's direct answer to accidental activation is 2.5.2 (Level A): never act on the down-event, act on the up-event, and let the user abort (by sliding off the target) or undo. Using the native `click` event satisfies it. 2.5.8 (AA) sets a 24 by 24 CSS px floor with a spacing fallback; 2.5.1 and 2.5.7 mean any swipe or drag action on a card needs a plain tap alternative, while browser-native scrolling is exempt from both.

### Cited Findings

**SC 2.5.2 Pointer Cancellation (Level A)**
- NORMATIVE. "For functionality that can be operated using a single pointer, at least one of the following is true:" No Down-Event: "The down-event of the pointer is not used to execute any part of the function"; Abort or Undo: "Completion of the function is on the up-event, and a mechanism is available to abort the function before completion or to undo the function after completion"; Up Reversal: "The up-event reverses any outcome of the preceding down-event"; Essential: "Completing the function on the down-event is essential." — [W3C Understanding SC 2.5.2, page updated 04 October 2026](https://www.w3.org/WAI/WCAG22/Understanding/pointer-cancellation.html)
- INFORMATIVE. Stated intent: "to make it easier for users to prevent accidental or erroneous pointer input." — [W3C Understanding SC 2.5.2](https://www.w3.org/WAI/WCAG22/Understanding/pointer-cancellation.html)
- INFORMATIVE. "The most accessible way to incorporate pointer cancellation is to make activation occur on the up-event." — [W3C Understanding SC 2.5.2](https://www.w3.org/WAI/WCAG22/Understanding/pointer-cancellation.html)
- INFORMATIVE. Abort mechanism: users who pick the wrong item "can cancel the action by moving their pointer or finger away from the target before releasing." — [W3C Understanding SC 2.5.2](https://www.w3.org/WAI/WCAG22/Understanding/pointer-cancellation.html)
- INFORMATIVE. Authors "can reduce the problem of users inadvertently triggering an action by using generic platform activation/click events that activate functionality on the up-event"; "the `click` event in JavaScript triggers on release of the primary mouse button" and "is device-independent and also works for touch and keyboard interaction." Down-events have platform names "such as 'touchstart' or 'mousedown'." — [W3C Understanding SC 2.5.2](https://www.w3.org/WAI/WCAG22/Understanding/pointer-cancellation.html)
- INFORMATIVE. Example: "For interface elements that have a single tap or long press as input, the corresponding event is triggered when the finger is lifted inside that element." — [W3C Understanding SC 2.5.2](https://www.w3.org/WAI/WCAG22/Understanding/pointer-cancellation.html)
- INFORMATIVE. Benefits: "Makes it easier for all users to recover from hitting the wrong target"; helps people with visual, cognitive and motor impairments "by reducing the chance that a control will be accidentally activated." — [W3C Understanding SC 2.5.2](https://www.w3.org/WAI/WCAG22/Understanding/pointer-cancellation.html)
- The Understanding page has no section on scrolling or on taps that occur during a scroll. — [W3C Understanding SC 2.5.2](https://www.w3.org/WAI/WCAG22/Understanding/pointer-cancellation.html)

**SC 2.5.8 Target Size (Minimum) (Level AA, new in WCAG 2.2)**
- NORMATIVE. "The size of the target for pointer inputs is at least 24 by 24 CSS pixels, except when:" Spacing (undersized targets pass if a 24 CSS px diameter circle centred on each target's bounding box does not intersect another target or another undersized target's circle), Equivalent, Inline, User agent control, Essential. — [W3C Understanding SC 2.5.8, page updated 02 November 2026](https://www.w3.org/WAI/WCAG22/Understanding/target-size-minimum.html)
- INFORMATIVE. Purpose: to help ensure "targets can be easily activated without accidentally activating an adjacent target." Also: "There is less chance of accidentally activating a neighboring target if a target is not immediately adjacent to another." — [W3C Understanding SC 2.5.8](https://www.w3.org/WAI/WCAG22/Understanding/target-size-minimum.html)
- INFORMATIVE. The page names "hand tremors, spasticity, and quadriplegia" among the conditions addressed, encourages meeting the minimum size even when spacing would pass, and points to SC 2.5.5 Target Size (Enhanced, AAA), 44 by 44 CSS px, for important controls. — [W3C Understanding SC 2.5.8](https://www.w3.org/WAI/WCAG22/Understanding/target-size-minimum.html)

**SC 2.5.7 Dragging Movements (Level AA, new in WCAG 2.2)**
- NORMATIVE. "All functionality that uses a dragging movement for operation can be achieved by a single pointer without dragging, unless dragging is essential or the functionality is determined by the user agent and not modified by the author." — [W3C Understanding SC 2.5.7, page updated 10 August 2026](https://www.w3.org/WAI/WCAG22/Understanding/dragging-movements.html)
- INFORMATIVE. "This criterion does not apply to scrolling and dragging gestures enabled by the user agent" (examples include touchscreen page dragging and drag to refresh), but "The criterion does apply if content actively suppresses the user agent's own scrolling functionality." — [W3C Understanding SC 2.5.7](https://www.w3.org/WAI/WCAG22/Understanding/dragging-movements.html)
- INFORMATIVE. The non-drag alternative "can't exclusively rely on a path-based gesture, such as swiping or 'flicking'." Rationale: "Not all users can accurately press and hold that contact while also repositioning the pointer." — [W3C Understanding SC 2.5.7](https://www.w3.org/WAI/WCAG22/Understanding/dragging-movements.html)
- INFORMATIVE. Difference from 2.5.1: in dragging "the direction of the dragging movement does not factor into the interaction at all"; in pointer gestures "the direction of the pointer movement matters." — [W3C Understanding SC 2.5.7](https://www.w3.org/WAI/WCAG22/Understanding/dragging-movements.html)

**SC 2.5.1 Pointer Gestures (Level A)**
- NORMATIVE. "All functionality that uses multipoint or path-based gestures for operation can be operated with a single pointer without a path-based gesture, unless a multipoint or path-based gesture is essential." — [W3C Understanding SC 2.5.1, page updated 10 August 2026](https://www.w3.org/WAI/WCAG22/Understanding/pointer-gestures.html)
- INFORMATIVE. "A path-based gesture involves an interaction where the movement of the pointer along a specific path matters" (swiping and flicking are the examples). Acceptable single-pointer alternatives are listed as "a tap, click, double tap, double click, long press, or click & hold." — [W3C Understanding SC 2.5.1](https://www.w3.org/WAI/WCAG22/Understanding/pointer-gestures.html)
- INFORMATIVE. The criterion applies to "gestures in the author-provided content"; browser-implemented gestures such as the vertical flick that scrolls the page are outside it. — [W3C Understanding SC 2.5.1](https://www.w3.org/WAI/WCAG22/Understanding/pointer-gestures.html)

### Inferences
- A card that activates on the native `click` event already meets 2.5.2, and gets the browser's own scroll disambiguation: a touch that turns into a scroll does not produce a click. Custom handlers on `pointerdown` / `touchstart` (or a long-press timer that fires while the finger is still down and moving) are where conformance and accidental activation go wrong.
- 2.5.2 treats "abort before completion" and "undo after completion" as equally acceptable. An overlay that opens on tap and is trivially dismissed can be argued to be an "undo", but the criterion does not ask for a confirmation step, so it gives no support for inserting an Info/Read chooser as a safety measure.
- WCAG allows long press as a single-pointer alternative, so a long-press menu on a card is conformant with 2.5.1; WCAG says nothing about its discoverability (that comes from Apple and NN/g, section 3).
- Swipe actions on cards (2.5.1) and drag-to-reorder shelves (2.5.7) each need a tap-only equivalent, for example a "more" button menu.
- Book cards are far larger than 24 px, so 2.5.8 matters mainly for small controls placed on or near cards (a ⋯ button, badges, shelf tabs) and for the gap between a small control and the card's own hit area.

### Gaps
- WCAG has no criterion or Understanding text about taps made during or just after a scroll; "scroll-stop" taps are outside what it addresses.
- No movement threshold (in px) for cancelling a tap is given in WCAG; the abort mechanism is described only as moving off the target.

## 2. What do NN/g, Baymard, Material Design 3 and Apple HIG say about modal vs non-modal dialogs, popovers, menus and bottom sheets on mobile?

### Takeaway
All sources treat modality as a cost that needs a justification: critical warnings, required input, or a short self-contained task. Choosing between "Info" and "Read" for a tapped book is none of these. Where an overlay is used on a phone, the guidance favours a bottom sheet over a popover, with several redundant exits (visible close, swipe down, Back, tap on scrim).

### Cited Findings

**NN/g on modality (COMMENTARY)**
- Definition: a modal dialog is "A dialog that appears on top of the main content and moves the system into a special mode requiring user interaction"; a nonmodal dialog does not disable the main content. — [NN/g, "Modal & Nonmodal Dialogs: When (& When Not) to Use Them", Therese Fessenden, 23 April 2017](https://www.nngroup.com/articles/modal-nonmodal-dialog/) (older; still NN/g's reference article)
- Listed costs of modals: "They interrupt the user's workflow"; "They cause users to forget what they were doing"; "They cause the users to create and address an extra goal — to dismiss the dialog"; they also block background content. — [NN/g, 2017](https://www.nngroup.com/articles/modal-nonmodal-dialog/)
- When to use: "Use modal dialogs for important warnings, as a way to prevent or correct critical errors"; "to request the user to enter information critical to continuing the current process"; to fragment a complex workflow into steps; to ask for information that "could significantly lessen users' work or effort." — [NN/g, 2017](https://www.nngroup.com/articles/modal-nonmodal-dialog/)
- When not to use: "Do not use modal dialogs for nonessential information that is not related to the current user flow"; avoid them in high-stakes flows such as checkout; avoid them for complex decisions needing information the modal hides. "Modal dialogs should be used for short, direct dialogs with the user." — [NN/g, 2017](https://www.nngroup.com/articles/modal-nonmodal-dialog/)
- "In situations where the task is not critical, a nonmodal dialog might be appropriate"; nonmodal dialogs let users "continue their activity and ignore them if they are irrelevant." The article warns that a prompt that is nonmodal and easily dismissed on desktop can turn into a full-screen modal on mobile that is not. Conclusion: "no one likes to be interrupted, but if you must, make sure it's worth the cost." — [NN/g, 2017](https://www.nngroup.com/articles/modal-nonmodal-dialog/)

**NN/g on bottom sheets (COMMENTARY)**
- Definition: "An overlay that is anchored to the bottom edge of a mobile device's screen." "A modal bottom sheet blocks any interactions with the background content while it is visible"; "Nonmodal bottom sheets don't require an interaction." — [NN/g, "Bottom Sheets: Definition and UX Guidelines", Page Laubheimer, 11 June 2023](https://www.nngroup.com/articles/bottom-sheet/)
- Bottom sheets are "especially useful when users are likely to need to refer to the main, background information", suit short interactions, "should not be used for displaying complex content", and should not replace page-to-page flows such as product-detail pages. — [NN/g, 2023](https://www.nngroup.com/articles/bottom-sheet/)
- Dismissal guidelines: support the phone's Back button / Back gesture to close the sheet; provide a visible Close or X button because the grab handle is "easy to ignore" and the button helps screen-reader and keyboard users; swipe-down is ambiguous (it can open the OS notification or control panel) and can be inaccessible to users who cannot swipe precisely; do not stack bottom sheets. — [NN/g, 2023](https://www.nngroup.com/articles/bottom-sheet/)
- The article reports an app (Soundbrenner) where an accidental downward swipe while scrolling sent users back to the home page, as an example of gesture conflicts with sheets. — [NN/g, 2023](https://www.nngroup.com/articles/bottom-sheet/)

**Apple Human Interface Guidelines (PLATFORM GUIDELINE)**
- "Present content modally only when there's a clear benefit. A modal experience takes people out of their current context and requires an action to dismiss, so it's important to use modality only when it helps people focus or make choices that affect their content or device." — [Apple HIG, Modality; change log latest entry 5 December 2023](https://developer.apple.com/design/human-interface-guidelines/modality)
- "Aim to keep modal tasks simple, short, and streamlined." "Always give people an obvious way to dismiss a modal view... in iOS, iPadOS, and watchOS apps, people typically expect to find a button in the top toolbar or swipe down." "Let people dismiss a modal view before presenting another one." — [Apple HIG, Modality](https://developer.apple.com/design/human-interface-guidelines/modality)
- Popovers: "A popover is a transient view that appears above other content when people click or tap a control or interactive area." "Use a popover to expose a small amount of information or functionality." — [Apple HIG, Popovers; no change-log date shown, copyright 2026](https://developer.apple.com/design/human-interface-guidelines/popovers)
- "Avoid displaying popovers in compact views... Reserve popovers for wide views; for compact views, use all available screen space by presenting information in a full-screen modal view like a sheet instead." — [Apple HIG, Popovers](https://developer.apple.com/design/human-interface-guidelines/popovers)
- Popover dismissal: "a popover generally closes when people click or tap outside its bounds or select an item in the popover." "Use a Close button for confirmation and guidance only." "People can unintentionally dismiss a nonmodal popover by clicking or tapping outside its bounds." "Show one popover at a time." "Avoid using a popover to show a warning. People can miss a popover or accidentally close it." — [Apple HIG, Popovers](https://developer.apple.com/design/human-interface-guidelines/popovers)
- Sheets: "A sheet helps people perform a scoped task that's closely related to their current context." "In iOS and iPadOS, a sheet can be either modal or nonmodal. When a nonmodal sheet is onscreen, people use its functionality to affect the parent view without dismissing the sheet." — [Apple HIG, Sheets; change log latest entry 24 March 2026](https://developer.apple.com/design/human-interface-guidelines/sheets)
- "Support swiping to dismiss a sheet. People expect to swipe vertically to dismiss a sheet instead of tapping a dismiss button." "In an iPhone app, consider supporting the medium detent to allow progressive disclosure of the sheet's content." "Include a grabber in a resizable sheet." — [Apple HIG, Sheets](https://developer.apple.com/design/human-interface-guidelines/sheets)

**Material Design (PLATFORM GUIDELINE, from search snippets only; see Gaps)**
- A modal bottom sheet places a scrim over the content behind it to show that content will not respond; tapping the scrim dismisses the sheet and the scrim. Guidance says to use a visible scrim and not an invisible one, because an invisible scrim "can mislead users about their ability to interact with the rest of the screen." A full-height modal sheet should include a close affordance. — [Material Design, Sheets: bottom (material.io, Material 2 era page; undated in snippet)](https://material.io/components/sheets-bottom)
- The Compose Material 3 API exposes a `shouldDismissOnClickOutside` property on `ModalBottomSheetProperties`, i.e. scrim-tap dismissal is the configurable default behaviour. — [composables.com mirror of androidx.compose.material3 docs](https://composables.com/jetpack-compose/androidx.compose.material3/material3/classes/ModalBottomSheetProperties.md)

**Baymard (COMMENTARY)**
- For AJAX overlays (and filtering, sorting, accordions, pagination), honour users' Back-button expectations: Back should close the overlay, not leave the page. — [Baymard, "3 Strategies for Handling Accidental 'Taps' on Touch Devices", Jamie Holst, 28 March 2017](https://baymard.com/blog/handling-accidental-taps-on-touch-devices)
- Baymard has a related article titled "4 Design Patterns That Violate 'Back' Button UX Expectations – 59% of Sites Get It Wrong" (20 July 2020); only the title and statistic were seen, not the body. — [Baymard blog listing](https://baymard.com/blog/mobile-product-list-hit-areas)

### Inferences
- The current pattern (small centred dialog with Info / Read) matches none of NN/g's four modal use cases and fails Apple's "clear benefit" test: the interruption exists only to ask a question the interface could avoid asking.
- An invisible or absent scrim on a blocking popover is the specific failure Material warns about: the library looks interactive but is not, which matches the reported "blocks the whole UI" frustration.
- Apple's advice against popovers in compact width, plus NN/g's sheet guidance, points to a bottom sheet (medium height, grabber, close button, scrim tap, swipe down, Back) if an overlay is kept at all.
- A nonmodal overlay removes the blocking cost: the first scroll or outside tap simply dismisses it without swallowing the gesture. Apple's note that nonmodal popovers are easily dismissed by accident is a drawback for forms but an advantage here, since nothing is lost.

### Gaps
- Material Design 3 text on dialogs, menus and bottom sheets (standard vs modal, when to use each) could not be read directly; m3.material.io returned no body content. The Material findings above are from Material 2-era pages via search snippets and should be checked against m3.material.io.
- No source read here states whether an overlay should dismiss on scroll of the underlying content; Apple and NN/g describe tap-outside, swipe-down, Back and close buttons only.
- NN/g's bottom-sheet article does not mention tap-on-scrim as a dismissal method (it is in Material's guidance); no usage data comparing dismissal methods was found.
- Radix UI specifics (the `modal` prop on Popover / DropdownMenu / Dialog, outside-pointer blocking, scroll locking) were not verified from official Radix docs; only community issue threads surfaced ([radix-ui/primitives issue 1159](https://github.com/radix-ui/primitives/issues/1159), [radix-ui discussion 1586](https://www.github.com/radix-ui/primitives/discussions/1586)). Check the official docs at [radix-ui.com Popover](https://www.radix-ui.com/primitives/docs/components/Popover) before relying on `modal={false}` behaviour.

## 3. What is the recommended primary action for tapping a content card, and where should secondary actions go?

### Takeaway
The consistent recommendation is one card, one hit area, one predictable destination: tapping opens the item (or its detail page). Secondary actions belong behind a visible "more" (⋯) control near the card; long press may duplicate them but must never be the only route because it is hidden.

### Cited Findings
- PLATFORM GUIDELINE (Material 2, via search snippet). "The primary action area of a card is typically the card itself. Often cards are one large touch target to a detail screen on a subject." Supplemental actions sit at the bottom of the card, limited to two plus an overflow menu; the overflow menu is typically top-right; "take care not to overload an overflow menu with too many actions." — [Material Design 2, Cards (m2.material.io; superseded by M3, undated in snippet)](https://m2.material.io/components/cards)
- COMMENTARY. Baymard's mobile product-list research (article dated 21 May 2013, old) found list items with multiple hit areas leading to different paths were a common problem, and recommends that the whole list item act as a single tap target with one destination, with thumbnail, title and price all leading to the product page. Seen via search summary only, body not read. — [Baymard, "Mobile Product Lists Need Very Distinct Hit Areas"](https://baymard.com/blog/mobile-product-list-hit-areas)
- COMMENTARY. "Use Contextual Menus for Secondary, Noncritical Actions": do not hide "essential, high-frequency actions behind an extra tap or click." — [NN/g, "Designing Effective Contextual Menus: 10 Guidelines", Kate Kaplan, 28 November 2025](https://www.nngroup.com/articles/contextual-menus-guidelines/)
- COMMENTARY. "Avoid Using Contextual Menus for One (Or Very Few) Action(s)": show one or two actions directly, because hiding them adds effort without saving space. — [NN/g, 2025](https://www.nngroup.com/articles/contextual-menus-guidelines/)
- COMMENTARY. "Place Contextual Menus near the Content They Affect"; "Ensure Contextual-Menu-Icon Visibility with Sufficient Size and Contrast"; "Icons representing contextual menus may be missed entirely" when small, faint or far from their content. Users read kebab / meatball icons as "more options" but often cannot predict the contents (low information scent). On touch, menus "may appear after a long press on a specific element", a trigger that is easy to miss. — [NN/g, 2025](https://www.nngroup.com/articles/contextual-menus-guidelines/)
- COMMENTARY. "Avoid Hamburger Icons for Triggering Contextual Menus"; "Make Contextual Menus Keyboard and Screen Reader Accessible." — [NN/g, 2025](https://www.nngroup.com/articles/contextual-menus-guidelines/)
- PLATFORM GUIDELINE. "Although a context menu provides convenient access to frequently used items, it's hidden by default, so people might not know it's there." — [Apple HIG, Context menus; change log latest entry 5 December 2023](https://developer.apple.com/design/human-interface-guidelines/context-menus)
- PLATFORM GUIDELINE. "Always make context menu items available in the main interface, too." "Support context menus consistently throughout your app." "Aim for a small number of menu items." On iOS the menu is revealed by "the system-defined touch or pinch and hold gesture", and it can show a preview that people can tap to open the item. — [Apple HIG, Context menus](https://developer.apple.com/design/human-interface-guidelines/context-menus)
- COMMENTARY. "Start with what works—simple controls that work in expected ways"; if an item does not look tappable, users will not know to tap it. — [Steven Hoober, "Design for Fingers, Touch and People, Part 3", UXmatters, 10 July 2017](https://www.uxmatters.com/mt/archives/2017/07/design-for-fingers-touch-and-people-part-3.php)
- INFORMATIVE (WCAG). Swipe actions need a non-path alternative (2.5.1), and the alternative to a drag cannot itself be only a swipe (2.5.7). — [W3C Understanding SC 2.5.1](https://www.w3.org/WAI/WCAG22/Understanding/pointer-gestures.html); [W3C Understanding SC 2.5.7](https://www.w3.org/WAI/WCAG22/Understanding/dragging-movements.html)

### Inferences
- For a library, "Read" (open the book) is the high-frequency primary action and "Info" is secondary. Applying NN/g guidelines 1 and 8 and the Material card model: tap on the card opens the book directly; Info moves to a small visible button on the card (or to a ⋯ menu if more actions exist), optionally duplicated on long press.
- With only two actions, NN/g's guideline 8 argues against any menu at all: show the second action as its own visible control instead of a chooser.
- A small Info / ⋯ button inside a tappable card creates a nested target; it needs at least 24 by 24 CSS px (ideally about 44 px) and a clear separation from the card's own hit area, or it becomes a new source of mis-taps.

### Gaps
- No published study comparing "tap opens item" against "tap opens action chooser" for media or book libraries was found.
- Current Material 3 card guidance was not readable; the "card is the primary action area" statement is from Material 2 and should be re-verified.
- No guidance specific to swipe actions on grid cards was found (swipe actions are documented for list rows); none of the sources read addressed it.
- The Baymard hit-area article is from 2013 and was seen only through a search summary.

## 4. What does the guidance say about tap-to-reveal actions and intermediate steps between the user and the content? Any evidence on interaction cost or error rates?

### Takeaway
Guidance is uniformly against routine intermediate steps: every user pays the cost on every use, and routine prompts become reflexive and stop protecting anyone. No quantitative study of the cost of a tap-to-reveal chooser was found; the evidence is qualitative usability-test observation.

### Cited Findings
- COMMENTARY. Requiring users to "demonstrate intent" (confirmation dialog, press-and-hold, swipe) is cheap to build but "very intrusive on the user experience"; it "requires extra effort from all users, including the many who did intend to perform the action"; the friction is "not very high" but is "a tax that's levied on all users", so it is best reserved for infrequent, high-severity actions. — [Baymard, Jamie Holst, 28 March 2017](https://baymard.com/blog/handling-accidental-taps-on-touch-devices)
- COMMENTARY. Modals make users "create and address an extra goal — to dismiss the dialog." — [NN/g, Fessenden, 2017](https://www.nngroup.com/articles/modal-nonmodal-dialog/)
- COMMENTARY. Routine confirmations lose effect: "if you cry wolf too many times, people will stop paying attention to the question"; "Such automated behavior provides no protection at all." Reserve confirmation for actions with serious, irreversible consequences; do not use it for routine actions. — [NN/g, "Confirmation Dialogs Can Prevent User Errors — If Not Overused", Jakob Nielsen, 18 February 2018, last reviewed 7 August 2026](https://www.nngroup.com/articles/confirmation-dialog/)
- COMMENTARY. Do not hide "essential, high-frequency actions behind an extra tap or click." — [NN/g, Kaplan, 28 November 2025](https://www.nngroup.com/articles/contextual-menus-guidelines/)
- PLATFORM GUIDELINE. "When possible, let people close one popover and open another with a single click or tap. Avoiding extra gestures is especially desirable." — [Apple HIG, Popovers](https://developer.apple.com/design/human-interface-guidelines/popovers)
- PLATFORM GUIDELINE. A modal experience "takes people out of their current context and requires an action to dismiss." — [Apple HIG, Modality](https://developer.apple.com/design/human-interface-guidelines/modality)

### Inferences
- The Info / Read chooser costs every intentional open one extra tap and one decision, and costs every accidental tap a dismissal. Direct open with Back as the escape costs intentional users nothing and accidental users one Back.
- Opening a book is fully reversible (Back returns to the library), so by Nielsen's and Baymard's criteria it does not qualify for an intent-confirming step.

### Gaps
- No published error rates, task times or A/B results for tap-to-reveal action choosers versus direct navigation were found. Baymard explicitly does not quantify how often accidental taps occurred in its testing.
- NN/g's dedicated interaction-cost article was not read in this pass; the interaction-cost statements above come from its modal and contextual-menu articles.

## 5. What causes accidental taps while scrolling touch lists, and what mitigations are recommended?

### Takeaway
Documented causes are taps made while intending to scroll or just after scrolling, grip adjustments, fingers resting on the screen while reading, undersized or crowded targets, and lower accuracy near screen edges. Mitigations: activate on up-event via native click, keep scroll-safe space between targets, suppress the tap that stops a moving scroll, and make consequences cheap to reverse instead of adding confirmation.

### Cited Findings
- COMMENTARY (usability-test observation). In mobile e-commerce testing, users "would often accidentally 'click'" items, typically while using a finger as a reading aid, adjusting their grip, or intending to scroll or having just scrolled. Some accidental taps were harmless; others made users leave pages they wanted to stay on or submit forms early; a few led to abandonment, mostly where data was lost. Not quantified. — [Baymard, Jamie Holst, 28 March 2017](https://baymard.com/blog/handling-accidental-taps-on-touch-devices)
- COMMENTARY. Touch accuracy depends on screen position: "Accuracy varies from 7 mm at the center of the screen to 12 mm at the corners"; one-handed use while carrying something can push the far-corner figure past 30 mm; rows at the edges should be at least 9 to 10 mm tall. — [Steven Hoober, UXmatters, 10 July 2017](https://www.uxmatters.com/mt/archives/2017/07/design-for-fingers-touch-and-people-part-3.php) (2017; the search summary notes Hoober has said his older figures are not always complete)
- COMMENTARY. Leave whitespace and margins so users can "feel confident about scrolling or gesturing in an area that's separate from any selectable content"; add space below the last item so it can scroll to mid-screen; space tappable items to prevent interference; bezels and curved screens make edge functions and gestures unreliable. — [Hoober, UXmatters, 2017](https://www.uxmatters.com/mt/archives/2017/07/design-for-fingers-touch-and-people-part-3.php)
- COMMENTARY. In Hoober's list study users scrolled content to a preferred position, concentrating taps in roughly the centre two-thirds of the screen; "interference" occurs when two targets fall within one accuracy circle. Search-summary level only. — [Steven Hoober, "Design for Fingers and Thumbs Instead of Touch", UXmatters, November 2013](https://uxmatters.com/mt/archives/2013/11/design-for-fingers-and-thumbs-instead-of-touch.php)
- COMMENTARY. Targets should be at least 1 cm by 1 cm physical size; targets must be big enough before spacing helps (Instagram's roughly 2 mm dismiss buttons were hard to hit even with about 2 mm spacing); stacked links and buttons fail when spacing is too small; "the fat fingers are not the real culprit", small targets are. Average fingertip 1.6 to 2 cm wide, thumb contact about 2.5 cm (MIT Touch Lab, as cited by NN/g). — [NN/g, "Touch Targets on Touchscreens", Aurora Harley, 5 May 2019](https://www.nngroup.com/articles/touch-target-size/)
- COMMENTARY. Baymard figures reported in search results: minimum mobile hit area 7 mm by 7 mm and minimum 2 mm spacing between tappable elements. Seen via a mirror of a Baymard article on colour swatches, not verified on baymard.com. — [Baymard guideline page, spacing between tappable elements](https://baymard.com/guidelines/1094-spacing-between-tappable-elements-on-mobile)
- INFORMATIVE (WCAG). Up-event activation plus sliding off the target to abort is the baseline protection; non-adjacent targets reduce neighbour mis-taps. — [W3C Understanding SC 2.5.2](https://www.w3.org/WAI/WCAG22/Understanding/pointer-cancellation.html); [W3C Understanding SC 2.5.8](https://www.w3.org/WAI/WCAG22/Understanding/target-size-minimum.html)
- PLATFORM IMPLEMENTATION (browser). Mozilla bug 1022956, "[Vertical Homescreen] Trying to stop a scroll starts an application" (Firefox OS era, fixed about 2014): above a velocity threshold (pref `apz.fling_stop_on_tap_threshold`) a tap "will stop the fling without dispatching a click to content"; below it the click is still delivered. Stated UX rationale: "no drive-by tappings", with a small threshold so very slow residual scrolling does not block legitimate taps. — [Mozilla Bugzilla 1022956](https://bugzilla.mozilla.org/show_bug.cgi?id=1022956)
- PLATFORM IMPLEMENTATION (Android, via search summary). AOSP's `AbsListView` treats a touch that lands during a fling as stopping the fling and not as an item click; Android's "touch slop" is "the distance in pixels a user's touch can wander before the gesture is interpreted as a movement-based gesture." — [AOSP framework commit mirror (e Foundation GitLab)](https://gitlab.e.foundation/e/os/android_frameworks_base/-/commit/57b867f3f568b026833c6208afdeff2168838ffd); [Android gestures training doc mirror (old)](https://stuff.mit.edu/afs/sipb/project/android/docs/training/gestures/movement.html)
- DEVELOPER REPORTS (anecdotal). Hybrid web apps have reported the tap that stops a scroll opening the item under the finger on Android. — [Ionic forum thread](https://forum.ionicframework.com/t/ionic4-5-android-dont-trigger-click-event-while-touch-stop-scrolling/196960); [Framework7 forum thread](https://forum.framework7.io/t/touch-when-scrolling/3274)

### Inferences
- Native platforms deliberately swallow the tap that stops a fling; a web app whose shelves use custom or JS-driven scrolling (carousels, drag libraries, pointer-event handlers) can lose that protection. A guard that ignores a card activation when the scroll container moved within the last few hundred milliseconds, or when the pointer travelled more than a slop distance (about 8 to 10 px) between down and up, reproduces the native behaviour. The threshold values are an inference from the Android/Mozilla designs, not a cited recommendation.
- Horizontal shelves inside a vertically scrolling page are a likely hotspot: a diagonal or short swipe may not exceed the scroll threshold on either axis and resolves as a click on the card under the finger.
- Cards that fill the screen edge to edge leave no "scroll-safe" area; Hoober's whitespace advice suggests gutters and section gaps that users can grab to scroll.
- A full-card hit area makes mis-taps more likely to land on something than a sparse layout does, so the cost of a landed mis-tap is the main lever: cheap and reversible (direct open plus Back, or a nonmodal overlay) beats blocking.

### Gaps
- No 2024 to 2026 source (Smashing Magazine, web.dev, A11y Project) specifically on scroll-stop or accidental taps in web lists was found in this pass; the mechanism evidence is from 2013 to 2017 research and older platform code.
- Current Chrome / Android WebView and iOS Safari behaviour for a tap that stops momentum scrolling was not verified from primary documentation.
- No measured accidental-tap rates for scrolling card grids were found; Hoober's and Baymard's material is observational, and no source tests a specific spacing value against mis-tap rate.
- "Delaying activation" as a mitigation was not found recommended in any source read; Baymard's time-delay advice concerns cancellable irreversible actions, not tap handling.

## 6. Undo / easy escape as an alternative to blocking UI, and preserving scroll position and context on dismissal

### Takeaway
Reversibility is the preferred safeguard across NN/g, Baymard, Hoober and WCAG 2.5.2: let the action happen and make it trivial to back out. For navigation, the Back button is the built-in undo, so overlays and item views must honour Back and return the user to the same place.

### Cited Findings
- COMMENTARY. Reversibility is the "ideal design strategy" from the user's perspective: the user acts with one tap and can "revert the action with a single press"; it avoids adding steps to intentional actions, at a higher implementation cost. — [Baymard, Jamie Holst, 28 March 2017](https://baymard.com/blog/handling-accidental-taps-on-touch-devices)
- COMMENTARY. For links and page navigation "we get 'undo' for free via the browser's 'Back' button"; overlays, filters and similar AJAX states should honour Back-button expectations. — [Baymard, 2017](https://baymard.com/blog/handling-accidental-taps-on-touch-devices)
- COMMENTARY. Undo is the preferred safeguard and confirmation a backstop for irreversible, serious actions. — [NN/g, Jakob Nielsen, 18 February 2018, last reviewed 7 August 2026](https://www.nngroup.com/articles/confirmation-dialog/)
- COMMENTARY. Users should be able to quickly correct mistakes or backtrack on choices (heuristic 3, user control and freedom); search-snippet level. — [NN/g, "User Control and Freedom"](https://www.nngroup.com/articles/user-control-and-freedom/)
- COMMENTARY. Either isolate risky actions or provide "the ability to undo these actions." — [Hoober, UXmatters, 10 July 2017](https://www.uxmatters.com/mt/archives/2017/07/design-for-fingers-touch-and-people-part-3.php)
- NORMATIVE (WCAG). SC 2.5.2 accepts "a mechanism... to abort the function before completion or to undo the function after completion." — [W3C Understanding SC 2.5.2](https://www.w3.org/WAI/WCAG22/Understanding/pointer-cancellation.html)
- COMMENTARY. Support Back for dismissing a bottom sheet; users may not realise they are in a sheet, and without Back support they become disoriented. Bottom sheets keep part of the current context visible, avoiding the reorientation and memory load of a separate page. — [NN/g, Laubheimer, 11 June 2023](https://www.nngroup.com/articles/bottom-sheet/)
- PLATFORM GUIDELINE. "Always give people an obvious way to dismiss a modal view." People "need to remember the context they were in before a modal view appears." — [Apple HIG, Modality](https://developer.apple.com/design/human-interface-guidelines/modality)
- PLATFORM GUIDELINE. "Always save work when automatically closing a nonmodal popover." — [Apple HIG, Popovers](https://developer.apple.com/design/human-interface-guidelines/popovers)

### Inferences
- Direct "tap opens book" is safe only if Back from the reader returns to the library at the same scroll position, same shelf tab and same horizontal shelf offset; otherwise an accidental open costs more than the current popover does.
- Any overlay kept on the library should push a history entry (or intercept Back) so the phone's Back gesture closes it instead of leaving the screen, and should not reset or lock-jump the scroll position underneath.
- A resumable state softens accidental opens further: opening a book by mistake should not change "last read" ordering or progress until the user actually reads.

### Gaps
- No source read here gives explicit guidance on restoring scroll position after dismissing an overlay or returning from a detail view; the scroll-position point is an inference from the Back-button and context-preservation guidance. Baymard's 2020 Back-button article likely covers it but its body was not read.
- No evidence was found quantifying user tolerance for accidental navigation with easy Back versus a blocking chooser.
