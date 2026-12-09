# Shrink the Entry Chunk, Cache Everything Else

The biggest speed-up available is to get the heavy libraries out of the 2.14 MB (673 kB gzip) main chunk so a phone downloads and runs only what the first screen needs, and to pair that with year-long immutable caching of hashed assets so repeat visits download nothing. Three further changes carry most of the remaining gain: start every startup data request at once from the locally stored session, stop a streamed chat token from re-rendering the whole app, and stop decorative effects from drawing when nobody can see them. All of these leave features and behaviour as they are. Bundler flags, a newer Vite and a service worker are not worth doing for speed: the flags move size by 1 to 2%, Vite 8 has no real output-size evidence, and a service worker reintroduces the reload-loop class of bug for one saved request. **Nothing in this report was measured on this app.** No build was run, no response header was fetched from the live site, and no trace was taken on a phone. "Measured" below means a cited source reports a number from its own test; "inferred" means the researchers reasoned from documented behaviour; "unconfirmed" means a claim could not be checked. The two app figures used (2.14 MB main chunk, 282 kB CSS) came from the build output handed to the researchers and were not re-verified.

## Seven changes carry most of the gain, and none alters a feature

The table ranks techniques by likely impact on a phone, then by risk of a visible behaviour change. Impact ratings are inferred for this app in every row; the evidence column says what backs the technique in general.

| # | Technique | Helps | Impact | Behaviour risk | Evidence |
|---|---|---|---|---|---|
| 1 | Lazy-load heavy libraries and pages out of the entry chunk; fix `manualChunks`; warm chunks on pointer-down and idle | First load | Highest | Low to medium (loading flashes, stale chunks after a deploy) | Inferred for this app; device slowdown ratios measured by V8 |
| 2 | `immutable` cache header on `/assets/`, exclude `/assets/` from the rewrite, guarded reload on `vite:preloadError` | Repeat visits | High | Low | Documented defaults; live header unconfirmed |
| 3 | Render from the stored session, drop any blocking `getUser()`, fire all startup reads together | Time to usable screen | High | Low | Documented client behaviour; waterfall arithmetic from TanStack |
| 4 | Memoise provider values, split state from actions, isolate streaming-token state | Every interaction, chat | High | Low | Documented React mechanics; no figure for the split alone |
| 5 | Reuse signed cover URLs until near expiry, sign in one batch | Library on repeat visits | High if covers are signed per load (unconfirmed) | Low | Documented CDN behaviour |
| 6 | Pause ambient canvas and CSS effects when hidden or covered; cap decorative loops at 30 fps | Scroll, taps, battery | Medium to high | Low | Guidance plus browser bug reports; no hard numbers |
| 7 | Fonts: preconnect, `<link>` instead of CSS `@import`, then self-host | First paint | Medium to high | None, low, low to medium | web.dev guidance; no recent benchmark |
| 8 | Throttle token updates, memoise markdown blocks, hoist plugin props, defer highlighting of the streaming block | Long chat replies | Medium to high | Low to medium (block boundaries) | Measured in a lab benchmark on a throttled laptop |
| 9 | `startTransition` on tab switches and filters | Tap response | Medium | Low | Documented; no measured INP gain found |
| 10 | `content-visibility: auto` on library cards, notes and chat messages | Tab open, scroll | Medium | Low to medium (Safari find-in-page) | Measured 7x on a demo page |
| 11 | Persist the last library and settings locally, show them at once, revalidate | Repeat visits | High | Medium (briefly shows old data) | Documented; a product call |
| 12 | `Access-Control-Max-Age` on Edge Function preflights | Each chat and TTS call | Small to medium | None | Documented header behaviour |
| 13 | RLS: index the policy column, `(select auth.uid())`, `to authenticated`, explicit `.eq('user_id')` | Query time | Small now, grows with data | Low | Measured by Supabase on 100k-row tables |
| 14 | Named columns, embedded selects, one startup RPC | Payload, round trips | Medium | Medium (every reader of the data must be checked) | Inferred |
| 15 | Diagnose the 282 kB stylesheet; move theme and feature CSS into lazy chunks | First paint | Medium | Medium (theme flash) | Inferred; cause undiagnosed |
| 16 | Give pdf.js a URL, not downloaded bytes, so it range-loads; virtualise pages | Opening a book | Medium | Medium | Documented; CORS headers unconfirmed |
| 17 | Styled static shell in `index.html` | Perceived load | Small to medium | Low to medium (CSP hash, theme flash) | Inferred |
| 18 | Build flags: `build.target`, terser, `resolve.dedupe`, `culori/fn` | Bundle size | Low (1 to 2%) | Low to medium | Minifier figure documented; rest unmeasured |
| 19 | React Compiler on React 18 | Re-renders | Unknown | Medium | Meta's figures only; none for React 18 |

Skip these: a service worker, a Vite 8 upgrade, build-time compression plugins, Early Hints, Speculation Rules, `zod/mini`, a lucide-react major upgrade, `three-minifier`, stripping `console` calls, virtualising ordinary lists, device-tier effect downgrades, and paid Supabase image transformations. Each either changes behaviour or visuals, or buys almost nothing.

## A 2.14 MB entry chunk is an import-graph problem, not a minifier problem

### Every module in the entry chunk runs at startup

A mid-range phone runs the same JavaScript **3 to 4 times slower** than a flagship, and a low-end one more than 6 times slower; V8's guidance is to split bundles above roughly 50 to 100 kB ([V8 blog](https://v8.dev/blog/cost-of-javascript-2019)). The main chunk is 20 times that ceiling. Because the file is streamed and parsed off the main thread, the cost a phone feels is download plus top-level evaluation of every module in the chunk, which is why moving a library to an async chunk beats any compression setting (inferred from the V8 article; no current per-kilobyte millisecond figure exists).

The fix is `React.lazy(() => import(...))` at module scope for pages, panels, dialogs and tabs, and a plain `await import()` inside the event handler for action-triggered libraries such as jspdf, jszip and acorn. React caches the load promise, so a warm-up `import()` and the later render share one fetch ([React docs](https://react.dev/reference/react/lazy)). Vite fetches a lazy chunk's shared dependencies in parallel and ships its CSS with it ([Vite 5 docs](https://v5.vite.dev/guide/features)). The likely best splits (inferred, since no analyzer was run) are the statically imported Index and Auth pages, and every feature that pulls three.js, recharts, react-markdown plugins, pdf.js, transformers or quickjs. A signed-in user never needs Auth; a signed-out user never needs Index.

Splitting only feels free when chunks are warm before the tap. Phones have no hover, so start the import on pointer-down and again during idle time after first paint, and wrap the state change in `startTransition` so the old screen stays up instead of flashing a fallback. No source measures the latency this saves.

### The current `manualChunks` object can defeat the splitting

Rollup's object form puts each listed package **and all its dependencies** into the named chunk ([Rollup docs](https://rollupjs.org/configuration-options/)). If the entry needs any module that lands in the `pdf` or `spark` chunk, the entry statically imports the whole chunk and `index.html` preloads it on every page load. The check takes a minute: open `dist/index.html` and read the `modulepreload` tags. Any pdf.js, three or spark file listed there is the bug. The safer rule is to name chunks only for startup code (React, router, Supabase, React Query) and leave lazy-only libraries unlisted, since Rollup already gives a dynamically imported library its own chunk.

Two warnings need attention. Vite's "dynamic import will not move module into another chunk" message marks a split that silently is not happening, because a static import of the same module exists in the same chunk ([Vite commit](https://github.com/vitejs/vite/commit/127c334)). That warning was removed for `node_modules` ([Vite PR #13884](https://redirect.github.com/vitejs/vite/pull/13884)), so a library imported both ways produces a clean log; only a bundle treemap shows it.

### Library-level fixes are few, and build flags are worth 1 to 2%

three.js does not tree-shake in practice because the renderer hard-wires most of the library ([three.js forum](https://discourse.threejs.org/t/vite-rollup-doesnt-tree-shake-threejs-when-using-r3f/68277)); treat it as one block, keep it behind a dynamic import, and confirm with `npm ls three` that only one copy is bundled. The default `culori` import bundles every colour space; `culori/fn` with explicit registration fixes that ([Culori guide](https://culorijs.org/guides/tree-shaking/)), but it preserves behaviour only if every colour mode the code can reach is registered. lucide-react already ships only imported icons ([Lucide docs](https://lucide.dev/guide/packages/lucide-react)). supabase-js and zod have no lighter path worth the rewrite.

Vite 5's esbuild minifier is "only 1 ~ 2% worse" than terser ([Vite 5 docs](https://v5.vite.dev/config/build-options)), so switching buys 10 to 40 kB raw on this chunk. Raising `build.target` removes 2020-era down-levelling but drops old Safari and Chrome, and no source quantifies the saving. Vite 8 is sold on build speed; its announcement gives no bundle-size figure ([Vite blog](https://vite.dev/blog/announcing-vite8)), and the single data point found is a toy app that came out 2.3% smaller ([dev.to](https://dev.to/curioustore_48788631d0e2e/vite-8s-rolldown-makes-builds-13x-faster-not-the-dev-server-2l3a)). Upgrade later, as its own task.

## One header makes repeat visits free, and the font chain blocks first paint

### Hashed assets need `immutable`, set by hand

Vercel's documented default is `cache-control: public, max-age=0, must-revalidate`, and its own table recommends `max-age=31536000, immutable` for hashed assets, noting that Next.js sets it automatically ([Vercel docs](https://vercel.com/docs/caching/cache-control-headers)). Vercel's Vite page documents only the SPA rewrite and says nothing about asset headers ([Vercel: Vite](https://vercel.com/docs/frameworks/frontend/vite)). So the app very likely revalidates every JS and CSS file on every visit. **This is unconfirmed until someone runs `curl -sI` against a live asset.** If it holds, a `headers` rule for `/assets/(.*)` removes those round trips entirely.

Ship two companions in the same deploy. First, narrow the rewrite to `/((?!assets/).*)` so a missing chunk returns a real 404 instead of `index.html`; Vercel supports negative lookahead in rewrites ([Vercel docs](https://vercel.com/docs/project-configuration/vercel-json)). Without this, an HTML fallback could be cached for a year under an asset URL. Second, handle `vite:preloadError`, which Vite emits when a dynamic import fails after a deploy ([Vite docs](https://vite.dev/guide/build)), with a reload guarded by a sessionStorage flag. This project has hit reload loops before, so the guard is required. Whether Vercel keeps old deployments' assets reachable is unconfirmed.

Compression needs nothing: Vercel applies Brotli automatically, on average 14% smaller than gzip for JavaScript and 17% for CSS ([Vercel docs](https://vercel.com/docs/how-vercel-cdn-works/compression)). A build-time compression plugin adds nothing.

### Fonts load through a three-step chain across two extra origins

A CSS `@import` of Google Fonts is found only after the app stylesheet downloads and parses, then opens a connection to one origin for the font CSS and a second for the files. web.dev's guidance is to use `<link>` instead of `@import`, preconnect to both origins, and self-host when a CDN with HTTP/2 is available ([web.dev](https://web.dev/articles/font-best-practices)). In rising order of risk: add the two preconnect tags (no risk); move the stylesheet to a `<link>` in `index.html` (low risk, needs the CSP to allow it); self-host the WOFF2 files under `/assets/`, which puts them under the immutable rule and removes both third-party connections. Font preloads need `crossorigin` even on the same origin or the file downloads twice ([web.dev](https://web.dev/articles/preload-critical-assets)). The researchers did not read the built CSS, the theme font list or the CSP, so the chain itself is inferred.

### 282 kB of CSS is 28 times what Tailwind expects

Tailwind says production CSS is usually "less than 10kB, even for large projects" ([Tailwind v3 docs](https://v3.tailwindcss.com/docs/optimizing-for-production)). The cause here is undiagnosed. The likely contributors are hand-written per-theme CSS (header art, rooms, worm effects, keyframes), a safelist, or an over-broad `content` glob. Counting bytes by origin in the built file settles it and changes nothing. CSS imported from a lazy component ships with that chunk ([Vite 5 docs](https://v5.vite.dev/guide/features)), so theme and feature CSS can leave the render-blocking file, provided the stored theme's CSS still loads before first paint.

A styled static shell inside `#root` replaces the bare "Loading…" text at no functional cost, since React replaces that markup on mount. It will flash the wrong colours unless it reads the stored theme first, and an inline script for that needs its exact hash in the CSP ([MDN](https://developer.mozilla.org/docs/Web/HTTP/Headers/Content-Security-Policy/script-src)). Early Hints do not help a response that is ready immediately ([Chrome docs](https://developer.chrome.com/docs/web-platform/early-hints)), and Speculation Rules target multi-page sites, not SPAs ([MDN](https://developer.mozilla.org/en-US/docs/Web/API/Speculation_Rules_API)).

## The stored session lets every startup request leave at once

### Auth should cost zero round trips for most returning users

`getSession()` reads the session from local storage and refreshes only when needed, while `getUser()` always makes a network request ([getSession](https://supabase.com/docs/reference/javascript/auth-getsession), [getUser](https://supabase.com/docs/reference/javascript/auth-getuser)). Supabase's warning against trusting `getSession()` applies to server code reading cookies. In a browser-only app the stored session only decides what the UI shows; row-level security still authorises every request (inferred, and sound). Any `getUser()` that blocks first paint is pure added latency. One trap: the client re-emits `SIGNED_IN` when the tab regains focus ([auth-js source](https://raw.githubusercontent.com/supabase/auth-js/master/src/GoTrueClient.ts)), so a loader keyed on that event refetches the whole library on every return to the tab. Key it on the user id changing instead.

### Each sequential step costs a full round trip

At 250 ms latency, four chained requests cost 1000 ms of waiting alone, and a client-rendered app already pays markup then JavaScript before any query starts ([TanStack Query](https://tanstack.com/query/v5/docs/framework/react/guides/request-waterfalls)). Nested providers that load in effects are the documented "nested component" waterfall. The flattening is one startup function that fires settings, notebooks, books and chat list together, started from the entry module rather than from an effect. Lazy-loading adds a step of its own (chunk, then query), so hoist a lazy panel's fetch to run alongside its chunk download.

Showing the last-known library from local storage while refetching removes the network from repeat-visit startup. It also shows a book deleted on another device for a moment. That is a product decision, not a free win, and the cache must be keyed by user, cleared on sign-out, and never hold signed URLs past expiry.

### Covers, policies and preflights each hide a repeated cost

Each signed URL carries a unique token and is cached separately; "generating a new signed URL per request means the cache never warms" ([Supabase Smart CDN](https://supabase.com/docs/guides/storage/cdn/smart-cdn)). If the app signs covers on every load (unconfirmed), every cover re-downloads every visit. Reusing each URL until near expiry fixes that without touching access control.

Supabase's RLS benchmarks on large tables show an index on the policy column taking a query from **171 ms to under 0.1 ms**, and wrapping `auth.uid()` in a `select` taking 179 ms to 9 ms ([Supabase discussion](https://github.com/orgs/supabase/discussions/14576)). A personal library has small tables, so absolute gains are smaller today and grow with chat history and storage objects.

Supabase's recommended CORS headers omit `Access-Control-Max-Age` ([Supabase docs](https://supabase.com/docs/guides/functions/cors)), and the browser default is 5 seconds ([MDN](https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/Access-Control-Max-Age)). Most chat and TTS calls therefore pay an extra preflight round trip; adding the header with 7200 removes it with no behavioural effect. For books, pdf.js range-loads only what visible pages need when given a URL ([pdf.js FAQ](https://github.com/mozilla/pdf.js/wiki/Frequently-Asked-Questions)); handing it downloaded bytes forces the whole file first. Whether Supabase Storage exposes the range headers across origins is unconfirmed.

## Once loaded, the app is slowed by fan-out, re-parsing and unseen drawing

### A context change re-renders every consumer, and `memo` does not stop it

React re-renders every component that reads a context when the provider's value changes identity, and `memo` does not block it ([react.dev](https://react.dev/reference/react/useContext)). With two whole-tree providers, a streamed token can re-render everything that reads chat state. The ladder, all behaviour-neutral: memoise each provider value and its functions, split state from actions, then move streaming-token state into its own context. Selector subscriptions are the next rung; one demo with 10,000 consumers went from **370 ms to 3 ms** per update, and its author warns real apps gain less ([Marmelab](https://marmelab.com/blog/2024/10/16/usecontextselector-a-faster-usecontext-for-react.html)). React Compiler 1.0 supports React 17 and up with a runtime package ([React blog](https://react.dev/blog/2025/10/07/react-compiler-1)), but it does not fix context fan-out, has no published React 18 figures, and whether the app's SWC plugin can run it is unconfirmed. Treat it as a later, separately tested step.

### Plain react-markdown is fine until replies get long and code-heavy

In a lab benchmark under 4x CPU throttle, react-markdown showed zero long frames on short and medium replies. On a 22,000-character reply with six code blocks, main-thread time was **11.6 s plain and 23.1 s with syntax highlighting**; the highlighter, not the parser, was the main cost ([LogRocket](https://blog.logrocket.com/react-markdown-alternatives-benchmarking-3-streaming-renderers/)). That test ran on a throttled laptop with a single message, not a phone. The recipe that keeps react-markdown: flush tokens to state at most every 50 ms, split the streaming message into blocks and memoise each so only the last re-parses ([AI SDK cookbook](https://ai-sdk.dev/v5/cookbook/next/markdown-chatbot-with-memoization)), keep plugin arrays and component maps at module level, and defer highlighting of the block still streaming. Inline figures and widget cards must sit inside stable-keyed blocks or their state resets.

### Transitions and `content-visibility` are the cheap interaction fixes

Marking a tab switch as a transition makes its render interruptible, with React yielding about every 5 ms ([Vercel](https://vercel.com/blog/how-react-18-improves-application-performance)), so the tap paints at once and content swaps a moment later. No measured tap-latency gain was found. For lists, `content-visibility: auto` with `contain-intrinsic-size` cut initial rendering from **232 ms to 30 ms** in web.dev's demo, and items stay in the DOM, so focus, menus and find-in-page keep working ([web.dev](https://web.dev/articles/content-visibility)). Exclude the streaming message, and check find-in-page on an iPhone, since a WebKit report of it failing has no confirmed fix ([WebKit bug](https://bugs.webkit.org/show_bug.cgi?id=283846)). Virtualisation removes items from the DOM and so changes behaviour; reserve it for PDF page lists.

### Decorative effects should cost nothing when unseen

web.dev's rule is to animate only `transform` and `opacity`, and it flags anything involving blur as slow to paint ([web.dev](https://web.dev/articles/animations-guide)). A blurred header or dock over an animated full-screen layer forces the blur to recompute every frame, the pattern behind a reported Firefox Android scroll-jank bug ([Mozilla bug](https://bugzilla.mozilla.org/show_bug.cgi?id=1732817)). No source measures blur cost on phone GPUs. The neutral fixes: cancel each effect's loop when its layer is off screen, covered, or the tab is hidden; cap decorative loops at 30 fps using the frame timestamp, since `requestAnimationFrame` runs at up to 120 Hz on newer phones ([MDN](https://developer.mozilla.org/en-US/docs/Web/API/Window/requestAnimationFrame)); and never read layout inside the loop. Capping device pixel ratio at 2 cuts fill work by 56% on a 3x phone (arithmetic), but it is a visual change and needs an eye on each theme. For covers, `loading="lazy"` with explicit width and height is the baseline, and first-viewport covers should not be lazy ([web.dev](https://web.dev/articles/browser-level-image-lazy-loading)).

## Nine checks decide which of these claims are true here

Several of the highest-ranked items rest on facts nobody looked up. Each check is quick and changes nothing: the `Cache-Control` header on a live `/assets/` file; the `modulepreload` list in the built `index.html`; a bundle treemap of the entry chunk (rollup-plugin-visualizer with source maps); the built CSS split by origin; whether fonts arrive by `@import` and whether the URLs carry `display=swap`; the CSP string; whether startup calls `getUser()` and whether covers are signed per load; whether Supabase negotiates HTTP/2 and returns 206 for a range request; and the DevTools back/forward cache test. The exact Vite 5 minor matters too, because tree-shaking of dynamic imports landed in June 2024 ([Vite issue](https://github.com/vitejs/vite/issues/14145)).

For before-and-after numbers, the `web-vitals` attribution build reports INP split into input delay, processing and presentation delay ([web-vitals](https://github.com/GoogleChrome/web-vitals)). High input delay points at streaming or animation loops, high processing at React rendering, high presentation delay at blur and layers. Long Animation Frames is Chromium-only ([Chrome docs](https://developer.chrome.com/docs/web-platform/long-animation-frames)), and several fixes above are WebKit-sensitive, so nothing counts as verified until it has run on a real iPhone.

Also unconfirmed: Vercel zstd and Early Hints support; the cost of opening the Realtime socket at startup; absolute Edge Function cold-start times; the Supabase guidance that awaiting Supabase calls inside an `onAuthStateChange` callback can deadlock (the doc page could not be re-read); and anything about Radix dialog and tooltip mount cost, which was not researched.

## Conclusion

The research reframes the job. The app's slowness on phones is less about any single slow thing and more about work done too early or too often: libraries loaded before they are needed, files revalidated that never change, requests queued behind each other, the whole tree re-rendered for one token, and effects drawn behind opaque screens. Every top-ranked fix removes work without touching a feature, which is why the "no behaviour change" rule costs almost nothing here.

The order matters more than the list. The nine checks come first because three of the top five rankings depend on them, and the splitting work should start from a treemap, not from guesses about which library is heaviest. The one genuine product decision is whether showing last visit's library for a moment counts as a behaviour change; everything else can be built, measured and shipped in the ranked order.
