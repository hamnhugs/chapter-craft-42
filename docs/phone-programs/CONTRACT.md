# Phone programs: the contract between app and page

Page → app (JSON over `BookwormNative`, as in `src/lib/nativeShell.ts`):

- `{type:"phone", id, action:"screenshot"}` → `phone-result` `{ok:true, saved:"<file name>"}`.
  What is on the screen right now goes to Pictures/Bookworm in the phone's gallery.
  Bookworm must be the assistant app; else `{ok:false, code:"assistant"}`. Locked: `{ok:false, code:"locked"}`.
  Never sent to the page or anywhere else.
- `{type:"phone", id, action:"youtube", query}` (or `video`: an 11-character id) → `{ok:true, shown, playing?:bool}`. Opens YouTube on that search
  (or playing it, if there is an honest way without a key or scraping). `shown` as for other actions.
- `{type:"phone", id, action:"media", do:"play"|"pause"|"next"|"previous"|"forward"|"rewind"}`: `forward` and `rewind`
  are new (YouTube control: jump ahead or back).
- `{type:"phone", id, action:"pin", program:"<id>", name}` → asks Android to put an icon on the home screen
  (the system shows its own question). `{ok:true, shown:"asked"}`; `{ok:false, code:"no_pin"}` if the launcher cannot.
- `{type:"program-state", running:bool, name}`: while true the page keeps running with the screen off or another app
  in front, with NO microphone use, and a notification "<name> is running" with a Stop button.

App → page:

- `info` gains `"programs": true`; its `phone` list gains `screenshot`, `youtube`, `pin`.
- `{type:"program-run", program:"<id>"}` when a home-screen icon was tapped (kept until the page says hello).
- `{type:"program-tick"}` twice a second while a program runs: the page's own timers are held back out of sight.
- `{type:"program-stop"}` when Stop on the notification was tapped.

App version 4.4.0-native, versionCode 8.

As built: `screenshot` can also answer `setting`, `not_allowed` (a protected screen), `screen_off`, `busy`,
`failed`; `pin` also `missing`, `locked`, `background`. `youtube` only searches and never says `playing`: YouTube's
"play from search" only searches, and it ignores `forward` and `rewind` (Galaxy A16), so the page does not use those.

Out of sight, the page's own timers come late, and after about a minute Chromium freezes the page: timers and
messages both stop (Galaxy A16, Android 16; not seen on the emulator's older WebView). So the app ticks, and while
a program runs out of sight it puts its messages in as script (`WebHost.post`). Nothing in the runner may depend on
`setTimeout`, `fetch` or a render.
