# Screen control: the contract between app and page

App 4.5.0-native, versionCode 9. Builds on docs/phone-programs/CONTRACT.md. The hands are an
Android AccessibilityService (`ScreenHands.kt`), off until the person turns it on in Android's settings.

## Page → app: `{type:"phone", id, action:"screen", op, …}` → `phone-result`

`info.phone` lists `screen` and `schedule` when the app is new enough. `info.screen` = `{on:bool}`; a later
change arrives as `{type:"screen-state", on}`.

| op | fields | answer (besides `ok`) |
| --- | --- | --- |
| `status` | | `on` (service connected), `locked`, `screenOff`, `session` |
| `settings` | | opens Android's accessibility settings |
| `begin` | `name`, `minutes` (1–240) | starts the session: the bar with Stop appears whenever another app is in front |
| `end` | | ends it |
| `line` | `text` | what the bar says now |
| `look` | `shot?:bool` | a LOOK (below) |
| `tap` | target, `long?:bool` | `did`, and a LOOK taken once the screen has settled |
| `type` | target?, `text`, `add?:bool`, `enter?:bool` | same. No target: the field with the cursor. Replaces unless `add` |
| `swipe` | `dir`: `up` `down` `left` `right` (finger movement), target? | same |
| `key` | `key`: `back` `home` `recents` `enter` `notifications` | same |

`begin` must come first; every op after it except `status`/`settings`/`end` needs the session.

**Target**, one of:
- `{stamp, i}`: element `i` of the LOOK with that stamp. If that element is gone: `code:"stale"` with a new LOOK.
- `{find:{text?, desc?, id?, cls?, nth?}}`: for saved steps. Exact, then ignoring case and punctuation. The
  app waits up to 8 s for it. Not there: `code:"not_found"` with a LOOK. Several and no `nth`: `code:"ambiguous"`.
  `nth` counts from 0 over what fits (`text` may fit `t` or `d`, and so may `desc`), leaving out `text` and `list` if anything else fits.
- `{x, y}`: thousandths of the screen's width and height (0–1000).

**LOOK**: `{stamp, app, pkg, w, h, keyboard:bool, changed:bool, els:[…], shot?:"<base64 jpeg>", noShot?}`.
Each element: `{i, k, t?, d?, id?, s?, b:[x,y,w,h]}`: `k` = `button` `field` `switch` `check` `tab` `image`
`list` `text` `item`; `t` = its words (a clickable row takes the words inside it); `d` = its hidden label if different;
`id` = the resource name without the package; `s` = any of `on` `off` `selected` `focused` `disabled` `scroll`
`password`; `b` in thousandths. Top to bottom, at most 120, only what is visible. A password field never has its words.
`changed` = differs from the LOOK before the act.

Refusals (`ok:false`): `off` (service not on), `no_session`, `locked`, `screen_off`, `stale`, `not_found`,
`ambiguous`, `private` (password field, or an app that is off limits: banks, wallets, password managers, Android
settings, installers, permission questions), `own` (Bookworm itself is in front: open an app first), `busy`, `failed`, `stopped`.

The app enforces `private` itself, whatever the page says.

## App → page

- `{type:"screen-stop", by:"button"|"keys"|"time"|"service"|"locked"}`: over. Nothing more is done, the page must stop too.
  `keys` = volume down held for a second and a half: works with gloves on.
- `{type:"program-tick"}` also comes during a session.
- While another app is in front the page stays awake because it is drawn, tiny, in the bar's own window.

## Schedule

- Page → app `{type:"phone", id, action:"schedule", items:[{id, at}]}` (ms): replaces the whole list. Answer `exact:bool`.
- App → page `{type:"schedule-due", id, at}` once it is time AND the phone is unlocked with the screen on. Otherwise a
  notification says it is waiting, and it comes after the next unlock. Kept until the page says `{type:"schedule-got", id}`.
  The page is loaded if it is not there. The list survives a restart of the phone.
- Bookworm never unlocks the phone.
