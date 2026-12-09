# React 18 runtime rendering and interaction performance (mobile focus)

Researcher notes, compiled 2026-12-09. Scope: techniques that make an existing React 18.3 client-rendered app (Vite, Tailwind 3, Radix/shadcn, react-markdown, canvas/WebGL ambient layers) feel faster without changing features or behaviour. Each finding marks how it was verified: "(page read)" means the page itself was fetched and read; "(search snippet only)" means the claim comes from a search-result summary and the page was not opened. Anything requiring React 19 or a newer Vite is flagged.

## 1. Context re-render cost: fixes for large providers, finding offenders, React Compiler on React 18

### Takeaway
Every consumer of a context re-renders whenever the provider's `value` changes identity, and `React.memo` does not stop that, so the two whole-tree providers are the most likely structural cost. The proven ladder is: memoise the provider value, split state from dispatch/actions, split fast-changing state (streaming tokens) from slow state, then move to selector subscriptions (use-context-selector or a `useSyncExternalStore` store). React Compiler 1.0 does support React 18 through `react-compiler-runtime`, and SWC now has a native transform with a `target: "18"` option, but the compiler does not by itself fix large-context fan-out.

### Cited Findings

Context mechanics (react.dev, page read)
- React re-renders all children that use a context starting from the provider that receives a different `value`; values are compared with `Object.is`; "Skipping re-renders with `memo` does not prevent the children receiving fresh context values." — [react.dev useContext](https://react.dev/reference/react/useContext)
- A provider value written as an inline object (`value={{ currentUser, login }}`) is a different object on every render of the provider component, so every `useContext` consumer deep in the tree re-renders even if the data did not change. The documented fix is `useCallback` on the functions plus `useMemo` on the value object. — [react.dev useContext](https://react.dev/reference/react/useContext)
- Note: the react.dev example uses `<AuthContext value=…>` as the provider, which is React 19 syntax; on React 18 it must be `<AuthContext.Provider value=…>`. The memoisation pattern is the same. — [react.dev useContext](https://react.dev/reference/react/useContext)

Splitting state and dispatch (search snippet only)
- Common pattern: expose frequently changing state in one context and the stable updater/dispatch in another; components that only dispatch do not receive a context update when state changes because the dispatch context value stays stable. — [GreatFrontEnd](https://www.greatfrontend.com/questions/quiz/how-would-one-optimize-the-performance-of-react-contexts-to-reduce-rerenders?format=quiz); [CodeSignal lesson](https://codesignal.com/learn/courses/performance-optimization-and-rendering-strategies/lessons/splitting-state-and-dispatch)

Selector subscriptions (page read)
- Marmelab demo with 10,000 consumer blocks: re-render after a context change took 370 ms with native `useContext` and 3 ms with `useContextSelector`; cold start 1156 ms vs 996 ms (no startup penalty). The author notes gains are smaller in more complex apps and that results should be measured before and after. — [Marmelab](https://marmelab.com/blog/2024/10/16/usecontextselector-a-faster-usecontext-for-react.html)
- Pattern: `import { createContext, useContextSelector } from "use-context-selector"`; `const color = useContextSelector(ThemeContext, v => v.color)`, ideally wrapped in a custom hook (`useColor`). — [Marmelab](https://marmelab.com/blog/2024/10/16/usecontextselector-a-faster-usecontext-for-react.html)
- Caveats: the context must be created with the library's own `createContext` (contexts from React's built-in `createContext`, e.g. a UI library's, cannot be used); the install adds the `scheduler` package; the update path is two-step (internal state, then each affected consumer). — [Marmelab](https://marmelab.com/blog/2024/10/16/usecontextselector-a-faster-usecontext-for-react.html)
- Marmelab's assessment of alternatives: `memo` splitting works but must be applied to every consumer; splitting contexts is easier but becomes cumbersome with many contexts; state libraries (Redux, Zustand) are effective but add abstraction. — [Marmelab](https://marmelab.com/blog/2024/10/16/usecontextselector-a-faster-usecontext-for-react.html)
- The use-context-selector README itself suggests `useSyncExternalStore` without any library for simpler cases (search snippet only). — [use-context-selector on GitHub](https://github.com/dai-shi/use-context-selector)
- Marmelab states the React Compiler "will not necessarily solve" large-context re-renders, because the memo-splitting technique needs component splitting as well as memoisation; the related context-selector RFC remains open with no decision. — [Marmelab](https://marmelab.com/blog/2024/10/16/usecontextselector-a-faster-usecontext-for-react.html)

Finding the offenders (search snippets only, except where noted)
- React Scan (MIT, by Aiden Bai) highlights re-rendering components visually; its `trackUnnecessaryRenders` option defines an unnecessary render as one where DOM output does not change (grey outline). The docs warn this tracking adds meaningful overhead, so keep it in development. Setup is a script tag or npm package. — [react-scan on GitHub](https://github.com/aidenybai/react-scan); [react-scan README 0.5.6](https://cdn.jsdelivr.net/npm/react-scan@0.5.6/README.md)
- why-did-you-render patches React to flag re-renders caused by unstable props; react-scan's README criticises it for lacking simple visual cues. — [react-scan on GitHub](https://github.com/aidenybai/react-scan)
- Common workflow: React Scan for a fast visual pass, then the React DevTools Profiler for why a component re-rendered and what it cost; the Profiler tab cannot be used against a normal production bundle. — [DebugBear](https://debugbear.com/blog/measuring-react-app-performance); [DEV Community](https://dev.to/krish_kakadiya_5f0eaf6342/supercharge-your-react-debugging-with-react-scan-find-performance-bottlenecks-easily-1hi8)
- Source-quality warning: several 2026 blog posts describe a "React DevTools 2026 (v2.1.0)" with a "Render Timeline" and native Lighthouse integration; these could not be verified against official sources and should not be relied on. — [example of the unverified claim](https://dev.to/johalputt/we-fixed-80-of-react-19-performance-issues-using-react-devtools-2026-and-lighthouse-100-3n02)

React Compiler on React 18 and Vite/SWC (pages read)
- React Compiler v1.0 was released 2025-10-07. It is "compatible with React 17 and up"; if not on React 19, set a minimum `target` in the compiler config and add `react-compiler-runtime` as a dependency. — [React Compiler v1.0 post](https://react.dev/blog/2025/10/07/react-compiler-1)
- Reported gains (Meta Quest Store, the only production figures in the post): initial loads and cross-page navigations improved by up to 12%, certain interactions more than 2.5x faster, memory neutral; "your mileage may vary." Sanity Studio and Wakelet are linked as case studies without figures in the post. — [React Compiler v1.0 post](https://react.dev/blog/2025/10/07/react-compiler-1)
- Install: `npm install --save-dev --save-exact babel-plugin-react-compiler@latest` (exact pin recommended). For Vite, keep `@vitejs/plugin-react` and add the compiler as a Babel plugin. At 1.0 the SWC plugin was described as unfinished ("this work isn't done"). — [React Compiler v1.0 post](https://react.dev/blog/2025/10/07/react-compiler-1)
- SWC now documents a native transform: `jsc.transform.reactCompiler: true` (or an options object) in `.swcrc`, requiring `@swc/core` v1.15.43 or later. `target` accepts `"17"`, `"18"` or `"19"` (default `"19"`); for React 18, install `react-compiler-runtime` and set `"reactCompiler": { "target": "18" }`. Other options include `compilationMode: "infer"`, `panicThreshold: "none"`, `gating`. The page has no stability section and does not mention `@vitejs/plugin-react-swc`. — [SWC React Compiler docs](https://swc.rs/docs/configuration/react-compiler)
- Oxc announced React Compiler support on 2026-08-18: the `oxc-transform-react` package applies the compiler, and Oxlint gained 22 compiler-powered rules. In Vite: install `@vitejs/plugin-react@^6.1.0` and `oxc-transform-react`, then `react({ compiler: true })`. This requires plugin-react 6.1+ for Vite 8 and is described as experimental. The only example uses `target: "19"`; React 18 is not addressed. Preliminary benchmark: more than 10x faster than the Babel plugin (files that took ~100 ms now ~10 ms). — [Oxc blog](https://oxc.rs/blog/2026-08-18-react-compiler-support)
- Compiler-powered lint rules ship in `eslint-plugin-react-hooks` `recommended` presets and do not require the compiler to be installed (e.g. `set-state-in-render`, `set-state-in-effect`, `refs`); the older `eslint-plugin-react-compiler` should be removed. — [React Compiler v1.0 post](https://react.dev/blog/2025/10/07/react-compiler-1)
- Conflict to note: a search summary says the React docs still call SWC support experimental, while the SWC docs present it as an ordinary option (search snippet only for the React-docs side). — [react.dev compiler installation](https://react.dev/learn/react-compiler/installation); [SWC docs](https://swc.rs/docs/configuration/react-compiler)
- An older GitHub thread reports a `react-compiler-runtime` failure with a particular `@vitejs/plugin-react` 4.3.0 and suggests 4.2.1; it predates the current setup and may be stale (search snippet only). — [gist](https://gist.github.com/poteto/37c076bf112a07ba39d0e5f0645fec43)

### Inferences
- For this app the order of attack is: (1) confirm both provider values are memoised and all action functions are stable; (2) split each provider into a state context and an actions context; (3) pull the streaming-token state out of the chat provider so that a token only re-renders the streaming message, not every chat-context consumer; (4) only then consider selectors. Steps 1 to 3 change no behaviour.
- A `useSyncExternalStore` store (React 18 built in) gives selector-style subscriptions with no new dependency and can sit behind the existing hooks (`useApp()`, `useChat()`) so call sites do not change. This is an inference from the README hint above, not a measured result.
- The compiler memoises components and values, so it removes the cost of consumers' children re-rendering, but each direct consumer of a changed context still re-renders. It complements rather than replaces context splitting (consistent with Marmelab's statement).
- Compiler adoption path on React 18.3 + Vite: Babel plugin via `@vitejs/plugin-react` is the route the React team documents and is the lowest-risk; the SWC native route exists on paper for React 18 but whether the installed `@vitejs/plugin-react-swc` exposes `jsc.transform.reactCompiler` needs checking in the repo; the Oxc route needs Vite 8 and has no stated React 18 support.
- The compiler changes memoisation, not semantics, but code that breaks the Rules of React can behave differently once memoised; running the `eslint-plugin-react-hooks` recommended preset first is the safe gate. It should be treated as a later, separately tested step.

### Gaps
- No published figures found for React Compiler on a React 18 app specifically (Meta's numbers are from their own stack).
- Whether `@vitejs/plugin-react-swc` passes `reactCompiler` through to SWC was not confirmed by any source read.
- No source read gives measured numbers for the state/dispatch split alone.
- The Sanity Studio and Wakelet compiler case-study figures were not retrieved.

## 2. Streaming chat: rendering token-streamed markdown cheaply

### Takeaway
The standard pattern is to split the message into top-level markdown blocks, memoise each block so only the last (growing) block is re-parsed, and throttle state updates (the AI SDK recipe uses 50 ms). A late-2026 benchmark found plain react-markdown is fine for short and medium replies even under 4x CPU throttle; the dominant cost on long, code-heavy replies was syntax highlighting, not react-markdown itself.

### Cited Findings

Block memoisation (page read)
- Vercel AI SDK v5 cookbook pattern: `marked.lexer(markdown)` splits the text into tokens, each token's `raw` string becomes a block; each block renders in a `memo`'d `<ReactMarkdown>` keyed `${id}-block_${index}` with a comparator on `content`; `useMemo` re-splits only when `content` changes. Rationale: without it the markdown is re-rendered on each token and the cost grows with conversation length. — [AI SDK v5 cookbook](https://ai-sdk.dev/v5/cookbook/next/markdown-chatbot-with-memoization)
- The same recipe passes `experimental_throttle: 50` to `useChat`, limiting data updates to one per 50 ms. — [AI SDK v5 cookbook](https://ai-sdk.dev/v5/cookbook/next/markdown-chatbot-with-memoization)
- The current (non-v5) version of that cookbook page no longer shows the hand-rolled pattern; it uses Streamdown, which handles incomplete markdown and memoises blocks by default, with `isAnimating={part.state === 'streaming'}`. — [AI SDK cookbook, current](https://ai-sdk.dev/cookbook/next/markdown-chatbot-with-memoization)
- Streamdown: the component is `React.memo`'d; markdown is parsed into blocks, each memoised separately; parsing is cached per block; only changed blocks re-render. Function/component props (plugins, custom components) are compared by reference and must be kept stable. It claims performance "stays consistent regardless of content length" but gives no measurements. — [Streamdown memoization docs](https://streamdown.ai/docs/memoization)

Benchmark (LogRocket, page read; Playwright, headless Chromium, production build, Apple M4, native and 4x CPU throttle; fixtures 1,963 / 4,703 / 22,229 characters; react-markdown 10.1.0, Streamdown 2.7.0, markstream-react 2.0.19, Comark 0.7.0)
- Short and medium fixtures: both react-markdown configurations had a median of zero long frame gaps (>33.4 ms); the article finds little performance reason to replace react-markdown for such replies. — [LogRocket](https://blog.logrocket.com/react-markdown-alternatives-benchmarking-3-streaming-renderers/)
- Long fixture (22k chars, six code blocks), frame-paced, 4x throttle: main-thread task time 11.6 s for react-markdown, 23.1 s for react-markdown + rehype-highlight, 6.2 s for Streamdown, 3.7 s for Markstream; long frame gaps 0 / 269 / 12 / 1; worst frame 33.1 ms / 54.1 ms / 1,053.5 ms / 41.1 ms. — [LogRocket](https://blog.logrocket.com/react-markdown-alternatives-benchmarking-3-streaming-renderers/)
- Long fixture, accelerated recorded timing, throttled: chunk-to-DOM latency for react-markdown with highlighting rose from 3.7 ms to 42.3 ms and crossed one frame (16.7 ms) at roughly 7,000 rendered characters; plain react-markdown ended at 17.6 ms; Streamdown 2.8 to 6.6 ms; Markstream about 1 ms. At native speed both react-markdown setups had zero median long frame gaps. — [LogRocket](https://blog.logrocket.com/react-markdown-alternatives-benchmarking-3-streaming-renderers/)
- Author's conclusion: for long code-heavy replies the highlighting plugin was the main cost; test update batching and deferred highlighting against the baseline before swapping libraries. Streamdown's ~1 s worst frame "needs investigation". Creating plugin instances on every render (as the Comark adapter did) is a suspected cause of very poor results (154.5 s main-thread time). — [LogRocket](https://blog.logrocket.com/react-markdown-alternatives-benchmarking-3-streaming-renderers/)
- Download size estimates (gzip): react-markdown 112.8 KiB, + rehype-highlight 164.5 KiB, Streamdown 218.9 KiB, Markstream 266.1 KiB (one level of static imports only; verify). — [LogRocket](https://blog.logrocket.com/react-markdown-alternatives-benchmarking-3-streaming-renderers/)
- Limits of the benchmark: desktop CPU with throttling rather than a phone; a single message; interaction latency (e.g. a Stop button) not measured. — [LogRocket](https://blog.logrocket.com/react-markdown-alternatives-benchmarking-3-streaming-renderers/)

Other claims (search snippet only, unverified)
- The author of StreamMD reports react-markdown parsing about 400,000 characters in total to render a ~1,300-character streamed response (re-parse on every token) versus about 1,300 for an incremental parser; this is the author's own demo. — [DEV Community](https://dev.to/jvoltci/i-made-streaming-markdown-300x-faster-heres-the-architecture-4a9f)

### Inferences
- Behaviour-preserving recipe for this app, keeping react-markdown: (a) buffer incoming tokens in a ref and flush to state at most once per animation frame or every ~50 ms; (b) render completed messages through a `memo`'d component whose props are stable; (c) for the streaming message, split into blocks and memoise per block; (d) hoist `remarkPlugins`, `rehypePlugins` and the `components` map to module-level constants so they are never recreated per render; (e) defer syntax highlighting of the block that is still streaming until it closes or the stream ends.
- Splitting by `marked.lexer` while rendering with react-markdown (remark) means two parsers; block boundaries can differ for constructs that span blocks (reference-style links, footnotes, loose lists). To keep output exactly identical this needs a visual check on real messages, or the split can be limited to safe boundaries (e.g. only split at fenced-code and heading boundaries).
- Index keys for blocks are stable during append-only streaming, which is why the recipe's `key` works.
- The biggest win is probably not the markdown at all but keeping a token update from re-rendering everything that reads the chat context (see section 1); the benchmark above measured a single message in isolation.
- App-specific risk: inline figure tokens and widget cards rendered inside chat messages must live inside the memoised block or their state resets when a block re-mounts; keys must not change as later blocks arrive.

### Gaps
- No published measurement found of the AI SDK memoisation recipe itself (before/after).
- No benchmark on a real phone; the only numbers are a throttled M4.
- No source read on rAF-based token batching with numbers; the 50 ms throttle is the only concrete published value.

## 3. Lists: virtualization vs `content-visibility: auto`

### Takeaway
`content-visibility: auto` with `contain-intrinsic-size: auto <estimate>` is the low-risk, behaviour-preserving first step: nodes stay in the DOM, so find-in-page, the accessibility tree and anchor links keep working, and web.dev reports up to 7x less rendering work on initial load. Virtualization is faster at the extreme (thousands of items) but removes nodes from the DOM and changes find-in-page, scroll and focus behaviour, so it is a larger change with more ways to alter behaviour.

### Cited Findings

content-visibility (pages read)
- web.dev example: initial rendering time fell from 232 ms to 30 ms (7x) by applying `content-visibility: auto` to chunked sections. — [web.dev content-visibility](https://web.dev/articles/content-visibility)
- Mechanism: the element gets layout, style and paint containment; while off-screen it also gets size containment and the browser skips styling, layout and painting of its subtree, rendering it just in time as it nears the viewport. — [web.dev content-visibility](https://web.dev/articles/content-visibility)
- Without a placeholder size an off-screen element has zero height and the scrollbar shifts as content renders. `contain-intrinsic-size: auto 300px` starts at 300px and then remembers the last rendered size. — [web.dev content-visibility](https://web.dev/articles/content-visibility)
- Off-screen content stays in the DOM and accessibility tree and can be searched and navigated to. Landmarks may clutter the accessibility tree while off-screen; `aria-hidden` handling is discussed. — [web.dev content-visibility](https://web.dev/articles/content-visibility)
- The saving only holds if code avoids DOM APIs that force rendering of skipped subtrees (for example measuring them). — [web.dev content-visibility](https://web.dev/articles/content-visibility)
- Support: Chrome 85, Edge 85, Firefox 125, Safari 18; Baseline Newly available on 2025-09-15. — [web.dev content-visibility](https://web.dev/articles/content-visibility)
- `content-visibility: hidden` keeps cached rendering state (faster to re-show than `display: none`); a Facebook experiment saw up to 250 ms faster back-navigation to cached views. But `hidden` removes the content from the accessibility tree and find-in-page. — [web.dev content-visibility](https://web.dev/articles/content-visibility); [Chrome: defer rendering heavy content](https://developer.chrome.com/docs/modern-web-guidance/guides/performance/defer-rendering-heavy-content)
- Nolan Lawson (emoji picker, ~20k to 40k DOM nodes): `content-visibility` alone gave about 15% faster initial load in Chrome and 5% in Firefox; together with replacing `<img loading="lazy">` by CSS backgrounds set via IntersectionObserver, about 45% (roughly 3 s to 1.3 s). — [Nolan Lawson](https://nolanlawson.com/2024/09/18/improving-rendering-performance-with-css-content-visibility/)
- Same post: find-in-page and the accessibility tree were unaffected and no ARIA changes were needed; `contain-intrinsic-size` must match the real size or content jumps while scrolling; a virtualized list would still be faster at that node count, at the price of more code and ARIA work. — [Nolan Lawson](https://nolanlawson.com/2024/09/18/improving-rendering-performance-with-css-content-visibility/)

content-visibility pitfalls (search snippets only)
- A WebKit bug reports that in Safari, text inside `content-visibility: auto` was not findable with find-in-page (matches flash and vanish); current fix status was not established. — [WebKit bug 283846](https://bugs.webkit.org/show_bug.cgi?id=283846)
- A Mozilla bug reports text-fragment links (`#:~:text=`) into an `auto` block not highlighting, while ordinary anchors work; open. — [Mozilla bug 1952515](https://bugzilla.mozilla.org/show_bug.cgi?id=1952515)
- Chromium forces a style update on all `content-visibility: auto` elements during find-in-page and accepts that cost. — [CSSWG archive](https://lists.w3.org/Archives/Public/public-css-archive/2020Dec/0067.html)
- A CSSWG participant: using `content-visibility: auto` without `contain-intrinsic-size: auto` "is a very bad idea". — [CSSWG archive](https://lists.w3.org/Archives/Public/public-css-archive/2024Nov/0784.html)
- A 2020 CSS-Tricks note reports noticeable jank when dragging the scrollbar quickly on a `content-visibility: auto` page; may be outdated. — [CSS-Tricks](https://css-tricks.com/?p=324466)

Virtualization libraries
- TanStack Virtual, May 2026 release (page read): cold mount of 100k items 6.1 ms to 4.5 ms; a `resizeItem` storm on 10k items 1.9 s to 1.3 ms; about 6.1 kB minified. iOS Safari momentum scrolling on dynamic-height lists, previously broken, now works (iOS cancels momentum when `scrollTop` is written during a touch scroll, so writes are deferred until scrolling settles). Jumping during backward scroll with dynamic heights is fixed by default. New `takeSnapshot()` + `initialMeasurementsCache` + `initialOffset` allow scroll restoration after remount. Reverse infinite scroll for chat was not included in that release. — [TanStack blog](https://tanstack.com/blog/tanstack-virtual-perf-and-ios)
- TanStack Virtual chat guidance (search snippet only): use a normal scroll container and normal item order rather than `column-reverse`; call `measureElement` for dynamic message heights; `anchorTo: 'end'` for prepend stability and streaming bottom growth. It remains a headless primitive, not a chat component. — [TanStack Virtual chat docs](https://tanstack.com/virtual/latest/docs/chat); [TanStack chat blog](https://tanstack.com/blog/tanstack-virtual-chat)
- react-virtuoso (search snippet only, third-party): described as the pragmatic choice with built-in dynamic height handling; a competing library's comparison table marks iOS Safari reverse scroll with unknown-size items as glitchy. — [PkgPulse guide](https://www.pkgpulse.com/guides/tanstack-virtual-vs-react-window-vs-react-virtuoso-2026); [virtua README](https://github.com/caprolactam/virtua)
- No head-to-head mobile benchmark of the two libraries was found. — [search coverage: TanStack Virtual docs](https://tanstack.com/virtual/latest/docs/chat)

### Inferences
- Recommended fit for this app: book library grid and notes list get `content-visibility: auto; contain-intrinsic-size: auto <card height>` per card or per row/shelf group. Chat history gets the same per message (with `auto` remembering real heights). This preserves DOM order, focus, find-in-page and Radix menus anchored to cards.
- `content-visibility` cuts style, layout and paint, but not React render cost or DOM node count; if profiling shows the React render of hundreds of cards is the bottleneck on tab switch, memoised cards (section 1) or virtualization address that, `content-visibility` does not.
- Virtualization is a behaviour change in practice: off-screen items leave the DOM (find-in-page, select-all, scroll-to-anchor, in-item state such as open menus or media all need handling), so it only fits the "no behaviour change" rule if those are verified. Reserve it for lists that are genuinely in the thousands.
- Chat-specific hazards with `content-visibility`: the streaming (last) message should be excluded so its growth is never estimated; scroll-to-bottom and "jump to message" logic that reads heights of skipped messages forces their layout and erases the gain.
- Safari find-in-page status with `content-visibility: auto` needs a manual check on an iPhone before shipping to the chat/notes lists, given the open-status WebKit report.
- PDF page lists are the one place where virtualization is close to mandatory (each page is a large canvas); see section 6.

### Gaps
- Current status of the Safari find-in-page bug (fixed or not) was not confirmed.
- No measured comparison of `content-visibility` vs virtualization for a few hundred cards on a mid-range phone.
- react-virtuoso's own documentation was not read; its claims here are second-hand.
- Scroll anchoring interaction (`overflow-anchor`) with `content-visibility` was not covered by any source read.

## 4. React 18 concurrency tools and yielding (useTransition, useDeferredValue, scheduler.yield)

### Takeaway
Marking tab switches and filter updates as transitions makes the expensive render interruptible (React yields to the browser about every 5 ms), so the tap or keystroke paints immediately; `useDeferredValue` does the same for a value you do not control, but only if the slow child is wrapped in `memo`. For non-React long tasks, `scheduler.yield()` with a `setTimeout` fallback is the recommended pattern; published case studies report INP reductions of about 50% (Trendyol) and up to 64% (PubTech).

### Cited Findings

Transitions and deferred values (pages read)
- With the concurrent renderer, low-priority (transition) renders yield to the main thread roughly every 5 ms, letting the browser handle input or higher-priority updates; synchronous rendering blocks until commit. — [Vercel: How React 18 improves application performance](https://vercel.com/blog/how-react-18-improves-application-performance)
- Pattern for filter inputs: keep the input bound to an urgent state and set the expensive state inside `startTransition`: `setText(v); startTransition(() => setSearchQuery(v));`. In the article's demo the synchronous baseline showed a total blocking time of 4425.40 ms with long tasks on every keystroke; the article says this falls "significantly" with the transition but gives no after figure. — [Vercel](https://vercel.com/blog/how-react-18-improves-application-performance)
- `useDeferredValue`: React first re-renders with the old deferred value, then re-renders in the background with the new one; that background render is interruptible and restarts if the value changes again. — [react.dev useDeferredValue](https://react.dev/reference/react/useDeferredValue)
- Pitfall: the slow component receiving the deferred value must be wrapped in `memo`; otherwise it re-renders on every keystroke anyway and the optimisation is defeated. The hook does not make rendering faster, only lower priority. — [react.dev useDeferredValue](https://react.dev/reference/react/useDeferredValue)
- Versus debounce/throttle: no fixed delay, adapts to device speed, and is interruptible; debounce/throttle remain useful for work outside rendering such as network requests. — [react.dev useDeferredValue](https://react.dev/reference/react/useDeferredValue)
- Caveats: pass primitives or objects created outside render (a new object each render causes needless background renders); if the update is already inside a transition, `useDeferredValue` returns the new value directly; effects of the background render fire only when it commits. — [react.dev useDeferredValue](https://react.dev/reference/react/useDeferredValue)
- Stale indicator pattern: `const isStale = query !== deferredQuery` and dim the old content with a delayed opacity transition. — [react.dev useDeferredValue](https://react.dev/reference/react/useDeferredValue)
- React's docs show the tab-switch pattern: mark the selected-tab update as a transition so it does not block interaction, and show pending state on the tab button (search snippet only). — [React 18 useTransition docs](https://18.react.dev/reference/react/useTransition)
- No measured INP before/after for a tab switch with `useTransition` was found in the sources searched. — [search coverage: Vercel](https://vercel.com/blog/how-react-18-improves-application-performance)

Breaking up long tasks (page read)
- Recommended helper: `function yieldToMain(){ if (globalThis.scheduler?.yield) return scheduler.yield(); return new Promise(r => setTimeout(r, 0)); }`. One-liner where prioritised continuation is not needed: `await globalThis.scheduler?.yield?.();`. — [web.dev Optimize long tasks](https://web.dev/articles/optimize-long-tasks)
- In loops, do not yield every iteration; yield when a deadline (default 50 ms) has passed since the last yield. Always `await` the yield; `forEach` with async callbacks does not yield correctly. — [web.dev Optimize long tasks](https://web.dev/articles/optimize-long-tasks)
- Support: `scheduler.yield()` in Chrome 129, Edge 129, Firefox 142; not Safari (the fallback still yields, without prioritised continuation). — [web.dev Optimize long tasks](https://web.dev/articles/optimize-long-tasks)
- `isInputPending()` is no longer recommended; yield regardless. Nested `setTimeout` calls incur a minimum 5 ms delay after five levels. A long task is any task over 50 ms. — [web.dev Optimize long tasks](https://web.dev/articles/optimize-long-tasks)

Case studies (search snippets only)
- Trendyol (React e-commerce): the case study is titled "reduced INP by 50%, resulting in a 1% uplift on click-through rate"; it adopted `scheduler.yield` with a `setTimeout` fallback after finding a 737.6 ms long task in an IntersectionObserver callback; the study notes React 18's concurrency features could have delivered the same gains but the team could not upgrade yet. The search summary quotes mobile INP of 963 ms on the listing page and a p75 fall from about 1,400 ms to about 650 ms; these two figures were not checked against the page. — [web.dev Trendyol case study](https://web.dev/case-studies/trendyol-inp)
- PubTech's consent platform used `scheduler.yield` with `postTask`/`setTimeout` fallbacks and reported INP improved by up to 64%, some customer pages from 470 ms to 230 ms. — [web.dev PubConsent case study](https://web.dev/case-studies/pubconsent-inp)

### Inferences
- Tab switches: wrapping the "active tab" state update in `startTransition` keeps the old tab visible and interactive until the new one is ready, and the tap feedback (button highlight via `isPending`) paints at once. Behavioural note: the visible content swaps slightly later rather than freezing; nothing else changes. This is the single cheapest INP fix for heavy tabs.
- Do not put controlled input values or the streaming-token state in a transition; only the derived expensive render.
- Transitions only help when the cost is React rendering spread over many components. One component that takes 200 ms by itself cannot be interrupted mid-component; that needs memoisation, splitting, or moving work off the render path.
- `useDeferredValue(value, initialValue)` (second argument) is React 19 only; on 18.3 use the single-argument form. `useTransition` with async actions is also React 19. (From prior knowledge; the page read did not state versions.)
- For work outside React (parsing a large localStorage blob, building search indexes, processing chapters), the deadline-based `yieldToMain` loop is the right tool; on iOS Safari it degrades to `setTimeout`, which still unblocks input.

### Gaps
- No published measured INP gain for `useTransition` on tab switches.
- `scheduler.postTask` priority levels (`user-blocking`, `user-visible`, `background`) were not described on the page read; not cited.
- The Vercel article gives a before figure but no after figure.

## 5. CSS and compositing cost on mobile GPUs

### Takeaway
Animate only `transform` and `opacity`; anything involving blur (shadows, `filter`, `backdrop-filter`) is paint-heavy, and `backdrop-filter` over changing content (scrolling, animated layers behind it) is the most widely reported mobile scroll-jank source. Use `will-change` sparingly and temporarily, since each layer costs memory and upload time. The strongest evidence here is from web.dev guidance and browser bug reports; hard numbers for blur radius and layer limits are only rules of thumb.

### Cited Findings

Properties and layers (pages read)
- Restrict animations to `opacity` and `transform` so they stay on the compositor. In web.dev's example, animating `top`/`left` dropped 50% of frames while the `transform` version dropped 1%. — [web.dev animations guide](https://web.dev/articles/animations-guide)
- "Anything that involves a blur (like a shadow, for example)" takes longer to paint; avoid animating any property that triggers layout or paint unless necessary. — [web.dev animations guide](https://web.dev/articles/animations-guide)
- `will-change` forces an element onto its own layer. Use it sparingly, not as an early optimisation; it suits elements that are always about to change (e.g. a sliding sidebar); for infrequent changes add it from JavaScript shortly before and remove it afterwards, because layer creation can itself cause performance issues. — [web.dev animations guide](https://web.dev/articles/animations-guide)
- "Every layer you create requires memory and management, and that's not free"; blanket promotion such as `* { will-change: transform }` is discouraged; on memory-limited devices the cost can outweigh the benefit. Each layer's texture must be uploaded to the GPU. — [web.dev compositor-only properties and layer count](https://web.dev/articles/stick-to-compositor-only-properties-and-manage-layer-count)
- Budget: aim for about 4 to 5 ms of compositing work during scrolling or transitions. — [web.dev compositor-only properties and layer count](https://web.dev/articles/stick-to-compositor-only-properties-and-manage-layer-count)
- To inspect: record in DevTools Performance with the paint profiler enabled, select a frame, open the Layers tab; it shows each layer and the reason it was created. — [web.dev compositor-only properties and layer count](https://web.dev/articles/stick-to-compositor-only-properties-and-manage-layer-count)

backdrop-filter and blur (search snippets only)
- In WebKit, `backdrop-filter` makes the nearest suitable ancestor a backdrop root and forces compositing; commonly that is the document element, adding an extra full-screen compositing layer. — [WebKit bug 271340](https://bugs.webkit.org/show_bug.cgi?id=271340)
- Firefox for Android: low scroll performance when `backdrop-filter: blur()` sits on top of changing content; disabling the backdrop filter on m.youtube.com immediately relieved the lag. — [Mozilla bug 1732817](https://bugzilla.mozilla.org/show_bug.cgi?id=1732817)
- Heuristics from developer guides, not measured benchmarks: phones handle roughly 3 to 5 simultaneous blur surfaces; cost climbs steeply past about 15px radius; 6 to 8px suggested on mobile; keep blurred regions small and avoid animating blur over large areas. — [glassmorphism guide](https://camoa.github.io/dev-guides/css/css-craft/glassmorphism-and-frosted-glass); [OpenReplay blog](https://blog.openreplay.com/creating-blurred-backgrounds-css-backdrop-filter/)
- Excessive implicit compositing creates many unneeded layers, consuming GPU memory, with flicker or crashes on low-end devices. — [besthub article](https://besthub.dev/articles/why-one-css-property-slowed-down-ios-and-how-a-single-line-fixed-it-20c33877cc48)
- web.dev recommends an image fallback rather than a polyfill where `backdrop-filter` is unsupported, for performance reasons. — [web.dev backdrop-filter](https://web.dev/articles/backdrop-filter)

Pausing and device hints
- `requestAnimationFrame` callbacks are paused in most browsers in background tabs and hidden iframes; callback frequency generally matches the display refresh rate (60, 75, 120, 144 Hz), so animation progress must be computed from the timestamp or it runs faster on high-refresh screens (page read). — [MDN requestAnimationFrame](https://developer.mozilla.org/en-US/docs/Web/API/Window/requestAnimationFrame)
- Adaptive loading (web.dev, 2019; search snippet only): use `navigator.deviceMemory`, `navigator.hardwareConcurrency` and `navigator.connection.saveData` to throttle animation frame rate and avoid expensive operations on low-end devices; Facebook used device classes based on cores and RAM. `deviceMemory` is Chromium only (no Firefox or Safari); `saveData` is Chromium only; the snippet says Safari lacks `hardwareConcurrency`, which is 2019-era data and may be out of date. — [web.dev adaptive loading](https://web.dev/articles/adaptive-loading-cds-2019)

### Inferences
- Applied to the per-theme ambient layers: a full-screen `position: fixed` layer that animates behind a `backdrop-filter` header or dock forces the blur to be recomputed every frame. Fixes that keep the look: animate only transform/opacity of pre-rendered elements; replace animated `filter: blur()` on large elements with a pre-blurred image or gradient moved by transform; keep `backdrop-filter` surfaces few and small; never animate blur radius or `box-shadow` (cross-fade two layers with opacity instead).
- Because `rAF` already pauses in hidden tabs, the remaining waste is (a) loops for layers that are on screen but covered or scrolled away, and (b) CSS animations, timers and WebGL contexts that keep running. Gate each ambient effect with an IntersectionObserver plus `document.visibilitychange`, and set `animation-play-state: paused` on hidden layers. No visible change when the layer is not visible.
- Device-tier gating (reduced particle counts, lower DPR, no blur on `deviceMemory <= 4` or `hardwareConcurrency <= 4`) does change the visuals on low-end phones, so under the "no behaviour change" rule it should be confined to imperceptible parameters (frame rate cap, resolution) or deferred to a separate decision. Because iOS exposes none of these hints, a short runtime frame-time measurement is the only portable signal.
- `contain: layout paint` (or `content`) on the ambient layer roots and the mascot overlay limits how far their invalidations spread; `contain: strict` on fixed-size canvases. Derived from the containment description in the content-visibility article; no measured figure.
- Layer explosion check: any element with `will-change`, 3D transforms, `backdrop-filter`, animated opacity/transform, or `position: fixed` may be promoted, and elements overlapping a promoted layer get promoted too. Inspect with the DevTools Layers panel on a phone-sized viewport before and after.

### Gaps
- No authoritative measured cost of `backdrop-filter` by blur radius or area on mobile GPUs was found; only bug reports and rules of thumb.
- `mix-blend-mode` cost: no source read.
- `prefers-reduced-motion`: no source read in this pass; it is a standard media query but uncited here.
- No source read on Tailwind 3 specifics (e.g. `backdrop-blur-*`, `transition-all`, `shadow` animation utilities) and their cost.
- No source read on Radix dialog/tooltip rendering cost (mount cost, portal count, a `TooltipProvider` per tooltip); this key area is unresearched.

## 6. Canvas, WebGL and PDF rendering

### Takeaway
For decorative canvases the main levers are pixel count (cap `devicePixelRatio`, commonly at 2), frame rate, and not running when unseen; OffscreenCanvas in a worker keeps the animation smooth when the main thread is busy and vice versa, and is supported in all current browsers (Safari 16.4+). For PDF pages the same pixel arithmetic applies: 3x rendering uses about 9x the memory of 1x.

### Cited Findings

Canvas 2D (page read)
- MDN tips: pre-render repeated drawing to an offscreen canvas and `drawImage` it; use integer coordinates to avoid sub-pixel anti-aliasing; do not scale images in `drawImage`; split scenes into layered canvases by update frequency; use a plain CSS background for large static backdrops; pass `{ alpha: false }` when no transparency is needed; batch calls and avoid needless state changes; redraw only what changed; avoid `shadowBlur`; avoid text rendering where possible; use `requestAnimationFrame` rather than `setInterval`. — [MDN Optimizing canvas](https://developer.mozilla.org/en-US/docs/Web/API/Canvas_API/Tutorial/Optimizing_canvas)
- Scaling with CSS transforms is GPU-accelerated; prefer a smaller canvas scaled up over a larger canvas scaled down. — [MDN Optimizing canvas](https://developer.mozilla.org/en-US/docs/Web/API/Canvas_API/Tutorial/Optimizing_canvas)
- The standard HiDPI recipe reads `canvas.getBoundingClientRect()` and multiplies by `devicePixelRatio`; resizing a canvas is often the most expensive way to clear it. — [MDN Optimizing canvas](https://developer.mozilla.org/en-US/docs/Web/API/Canvas_API/Tutorial/Optimizing_canvas)

devicePixelRatio (search snippets only)
- Three.js guidance: clamp with `Math.min(window.devicePixelRatio, 2)`; fill rate is the main bottleneck on mobile GPUs. — [three.js article](https://salivity.github.io/three.js/article/three-js-mobile-performance-limit-device-pixel-ratio)
- A three.js forum contributor: there is no magic pixel ratio that guarantees performance; adjust resolution from measured frame rate. — [three.js forum](https://discourse.threejs.org/t/restricting-viewport-size-for-mobile/7270)
- A WebKit bug reports Cesium's performance halved on iOS 15 when using full `devicePixelRatio`. — [WebKit bug 230973](https://www2.webkit.org/show_bug.cgi?id=230973)
- PlayCanvas suggests a startup benchmark or GPU-renderer string tiers to choose DPR at runtime on mobile. — [PlayCanvas docs](https://developer.playcanvas.com/user-manual/optimization/runtime-devicepixelratio/)

OffscreenCanvas (page read)
- Pattern: `const offscreen = canvas.transferControlToOffscreen(); worker.postMessage({ canvas: offscreen }, [offscreen]);` then draw in the worker using the worker's `requestAnimationFrame`. — [web.dev OffscreenCanvas](https://web.dev/articles/offscreen-canvas)
- Benefit: a busy main thread does not stall the worker's animation, and heavy drawing does not block the UI. No benchmark figures are given. — [web.dev OffscreenCanvas](https://web.dev/articles/offscreen-canvas)
- Support: Chrome 69, Edge 79, Firefox 105, Safari 16.4. Limits: no DOM in the worker; libraries such as three.js expect `canvas.style.width/height` and need stubs. — [web.dev OffscreenCanvas](https://web.dev/articles/offscreen-canvas)

Frame pacing (page read)
- rAF runs at display refresh rate (up to 120/144 Hz) and pauses in background tabs; use the timestamp argument for time-based motion. — [MDN requestAnimationFrame](https://developer.mozilla.org/en-US/docs/Web/API/Window/requestAnimationFrame)

PDF pages (search snippets only; mostly one vendor blog with a commercial interest)
- react-pdf paints the canvas at device pixel ratio by default (often 3x on phones); capping with `Math.min(2, window.devicePixelRatio)` is suggested since 3x uses roughly 9x the memory of 1x; canvas memory is width x height x 4 bytes. — [Nutrient: react-pdf performance](https://www.nutrient.io/blog/react-pdf-performance-optimization/)
- Thumbnails: `devicePixelRatio={1}` brings each thumbnail to about 117 KB. — [Nutrient: thumbnails](https://www.nutrient.io/blog/react-pdf-thumbnails-page-navigation/)
- react-pdf has no built-in virtualization; wrap page lists in react-window or react-virtuoso and render only the visible slice; an LRU of about 20 rendered pages is suggested. — [Nutrient: react-pdf performance](https://www.nutrient.io/blog/react-pdf-performance-optimization/)
- Memoise the `file` and `options` props; they are compared with `===`, so a fresh object each render can trigger reloads. — [Nutrient: react-pdf performance](https://www.nutrient.io/blog/react-pdf-performance-optimization/)
- Setting a canvas's width and height to zero makes most browsers release its graphics memory immediately (noted in react-pdf's PageCanvas source). — [react-pdf PageCanvas source copy](https://cdn.jsdelivr.net/npm/react-pdf-with-legacy-pdfjs@0.0.2/src/Page/PageCanvas.jsx)

### Inferences
- A full-screen ambient canvas on a 3x phone draws 9 pixels for every CSS pixel; capping DPR at 2 cuts fill work by 56%, at 1.5 by 75%. For soft, blurry decorative effects (glow, dust, sky) a lower cap is usually invisible, but it is technically a visual change and should be eyeballed per theme.
- Throttle decorative loops to 30 fps by skipping frames using the rAF timestamp (`if (t - last < 33) return`); this also stops 120 Hz phones from doing 4x the work of a 30 fps target. Keep motion time-based so speed is unchanged.
- Never read layout (`getBoundingClientRect`, `offsetWidth`, `getComputedStyle`) inside the rAF loop; measure once and update from a ResizeObserver. The MDN HiDPI recipe does a layout read and belongs in the resize handler only.
- Stop the loop entirely (cancel rAF, do not just skip drawing) when the layer is not intersecting, the tab is hidden, or the theme is not active; for WebGL also avoid holding several contexts alive across themes.
- OffscreenCanvas suits the 2D/WebGL ambient layers because they are self-contained and need no DOM; it protects the decoration from chat-streaming jank and protects taps from the decoration's draw cost. It is a moderate refactor (worker bundle, resize messages) and should come after the cheaper caps.
- A DPR cap on PDF pages affects text sharpness, so unlike decoration it is a visible quality trade-off; virtualising pages and releasing off-screen canvases are the behaviour-neutral wins there.

### Gaps
- No measured figures for OffscreenCanvas gains.
- No source read on WebGL-specific practices (MDN WebGL best practices was found but not opened): context loss handling, `powerPreference`, `antialias: false`, shader precision.
- react-pdf's own documentation and wiki were not read; the PDF findings rest on a vendor blog.
- Cost of react-pdf's text and annotation layers on mobile: no measurement found.

## 7. Cover thumbnail images

### Takeaway
Native `loading="lazy"` plus explicit `width`/`height` is the baseline; do not lazy-load covers in the first viewport. Supabase can serve resized WebP covers through its render endpoint, but it requires the Pro plan and is billed per distinct origin image.

### Cited Findings
- `loading="lazy"` defers an image until it nears the viewport; Chrome's distance thresholds are 1250px on 4G and 2500px on 3G or slower (reduced in July 2020 from 3000px and 4000px), and are not configurable. — [web.dev browser-level lazy loading](https://web.dev/articles/browser-level-image-lazy-loading)
- Set `width` and `height` on every `<img>` to reserve space; without them lazy images cause layout shift and may all load at once in galleries. — [web.dev browser-level lazy loading](https://web.dev/articles/browser-level-image-lazy-loading)
- Do not lazy-load images visible on load, especially the LCP image; use `fetchpriority="high"` for the LCP image. — [web.dev browser-level lazy loading](https://web.dev/articles/browser-level-image-lazy-loading)
- Images hidden with `display: none` are not loaded, but `opacity: 0` images are; since Chrome 121 horizontal carousels use the vertical thresholds. Lazy loading works on `<img>`, not CSS backgrounds. Support: Chrome 77, Firefox 75, Safari 15.4. — [web.dev browser-level lazy loading](https://web.dev/articles/browser-level-image-lazy-loading)
- In one large-grid case, `<img loading="lazy">` still carried measurable per-image cost in Chromium (reported as a bug), and replacing 20k lazy images with CSS backgrounds toggled by IntersectionObserver made load about 40% faster. This is relevant only at very large image counts. — [Nolan Lawson](https://nolanlawson.com/2024/09/18/improving-rendering-performance-with-css-content-visibility/)
- Supabase image transformations: `getPublicUrl(path, { transform: { width, height, quality, resize } })` yields `/storage/v1/render/image/public/<bucket>/<file>?width=…&height=…`; signed URLs and `download` accept `transform` too (options are baked into a signed token). — [Supabase image transformations](https://supabase.com/docs/guides/storage/serving/image-transformations)
- Options: `width`/`height` 1 to 3000; `quality` 20 to 100 (default 80); `resize` `cover` (default), `contain`, `fill`; automatic format selection currently serves WebP only (AVIF "coming"); `format: 'origin'` opts out. Limits: 50 MB and 110 MP per source image. — [Supabase image transformations](https://supabase.com/docs/guides/storage/serving/image-transformations)
- Availability: Pro plan and above; Pro and Team include 100 origin images per billing cycle, then $5 per 1,000 origin images. Self-hosted stacks use imgproxy. — [Supabase image transformations](https://supabase.com/docs/guides/storage/serving/image-transformations)

### Inferences
- A library grid showing covers at about 120 to 160 CSS px wide needs at most a 320 to 480px-wide source on a 3x phone; serving the original upload instead costs download, decode time and GPU memory. If the backend is managed through Lovable Cloud, whether image transformations are enabled (and whether the plan allows them) must be checked before relying on the render endpoint; a behaviour-neutral alternative is generating a thumbnail at upload time.
- Because transformations are billed per origin image, a library of a few hundred covers falls in the low single-dollar range per cycle beyond the included 100; using two or three fixed widths (not arbitrary sizes) keeps CDN cache hits high.
- Shelf carousels that scroll horizontally will load covers early in Chrome 121+ (vertical thresholds applied), so lazy loading helps less there than in the vertical grid.

### Gaps
- `decoding="async"`: no source read in this pass; uncited.
- Supabase caching behaviour and `cacheControl` on upload were not covered on the page read; Smart CDN behaviour for transformed images is unverified.
- `srcset`/`sizes` guidance was not sourced in this pass.

## 8. Startup main-thread work (localStorage, IndexedDB, effects)

### Takeaway
The available measurements suggest localStorage reads and `JSON.parse` are cheap for modest payloads (a few ms for ~500 KB on desktop), so this is only worth changing if a trace on a throttled profile shows it; the data is old and thin, and nothing found measures it on a current mid-range phone.

### Cited Findings (search snippets only)
- One benchmark timed about 500 KB of JSON in localStorage at roughly 5.9 ms to write and 3.3 ms to read, noting reads still block the main thread. — [Peterbe.com](https://www.peterbe.com/plog/localstorage-is-fast)
- Wikimedia profiling put a localStorage cost at 1.7 ms, well under the 50 ms long-task threshold; `JSON.parse` plus a loop took about 0.1 ms in a local test. — [Wikimedia Phabricator T336527](https://phabricator.wikimedia.org/T336527)
- localStorage is synchronous and backed by file I/O; the first read in a fresh browser process can carry the cost of loading the origin's data from disk. — [Web Performance Calendar](https://calendar.perfplanet.com/2012/is-localstorage-performance-a-problem); [Steve Souders](https://www.stevesouders.com/blog/2014/02/11/measuring-localstorage-performance)
- Nolan Lawson recommends IndexedDB for large data and localStorage for small amounts needing synchronous access. — [Nolan Lawson](https://nolanlawson.com/2015/09/29/indexeddb-websql-localstorage-what-blocks-the-dom/)
- A long task is anything over 50 ms; work can be chunked with a deadline-based yield loop (page read). — [web.dev Optimize long tasks](https://web.dev/articles/optimize-long-tasks)

### Inferences
- Desktop figures of 3 to 6 ms for 500 KB suggest tens of ms on a mid-range phone at 4x to 6x slowdown, which is a long-task risk only for large blobs (cached libraries, chat history). Measure by wrapping startup reads in `performance.mark/measure` under 4x CPU throttling before changing anything.
- Behaviour-preserving mitigations if it shows up: read each key once and cache in memory; use lazy `useState(() => read())` initialisers so reads do not repeat on re-render; parse only keys needed for first paint and defer the rest to idle time; avoid writing the whole blob on every state change (debounce writes, which does not alter what is eventually stored).
- For non-critical startup effects (analytics, prefetching, warming caches, non-visible theme assets), schedule after first paint with `requestIdleCallback` and a `setTimeout` fallback. `requestIdleCallback` support in Safari is recent or missing depending on version, so the fallback is required. (From prior knowledge; not sourced in this pass.)
- Layout thrash in effects: a `useLayoutEffect`/`useEffect` that reads layout after writing styles forces synchronous reflow; the LoAF `forcedStyleAndLayoutDuration` field (section 9) reports exactly this per script, which is the practical way to find it.

### Gaps
- No current (2024 to 2026) measurement of localStorage + JSON.parse cost on mobile was found.
- `requestIdleCallback` guidance and current Safari support were not sourced in this pass.
- IndexedDB startup cost (opening the database, first transaction) was not researched.
- No source read on forced-reflow patterns in React effects specifically.

## 9. How to measure

### Takeaway
Use the `web-vitals` attribution build to capture INP with its breakdown (input delay, processing, presentation delay) and the Long Animation Frames entries behind it, then reproduce the worst interactions in the DevTools Performance panel with CPU throttling. LoAF is Chromium only, so iOS Safari needs on-device testing by feel or with Safari's own tools.

### Cited Findings (pages read unless noted)
- `web-vitals` v5: `import { onINP } from 'web-vitals/attribution'`; the attribution build adds about 1.5 KB brotli. INP thresholds: good at or below 200 ms, needs improvement up to 500 ms, poor above. — [web-vitals on GitHub](https://github.com/GoogleChrome/web-vitals)
- INP attribution fields: `interactionTarget`, `interactionType`, `inputDelay`, `processingDuration`, `presentationDelay`, `longAnimationFrameEntries`, `longestScript`, `totalScriptDuration`, `totalStyleAndLayoutDuration`, `totalPaintDuration`, `loadState`. — [web-vitals on GitHub](https://github.com/GoogleChrome/web-vitals)
- Options: `reportAllChanges: true` reports whenever INP changes; `durationThreshold` default 40 ms. — [web-vitals on GitHub](https://github.com/GoogleChrome/web-vitals)
- SPA caveat: soft navigations are measured only in Chromium 151 and later with `reportSoftNavs: true`, which resets INP per soft navigation and changes how the first page's metrics are finalised; other browsers report as before. — [web-vitals on GitHub](https://github.com/GoogleChrome/web-vitals)
- The README lists INP as supported in Chromium, Firefox and Safari. — [web-vitals on GitHub](https://github.com/GoogleChrome/web-vitals)
- Long Animation Frames: a frame whose rendering update is delayed beyond 50 ms. Observe with `new PerformanceObserver(cb).observe({ type: 'long-animation-frame', buffered: true })`. Key fields: `blockingDuration`, `scripts[]` (scripts over 5 ms, with `invoker`, `sourceURL`, `forcedStyleAndLayoutDuration`). — [Chrome LoAF docs](https://developer.chrome.com/docs/web-platform/long-animation-frames)
- LoAF shipped in Chrome/Edge 123; Firefox and Safari do not support it. Attribution names a script's entry point, not the slowest function; some long frames have no script entries because the cause is rendering work; the buffer holds 200 entries. — [Chrome LoAF docs](https://developer.chrome.com/docs/web-platform/long-animation-frames)
- Layers and paint cost: DevTools Performance recording with paint profiler, then the Layers tab for per-layer reasons. — [web.dev compositor-only properties and layer count](https://web.dev/articles/stick-to-compositor-only-properties-and-manage-layer-count)
- React-level: React DevTools Profiler for commit durations and "why did this render"; React Scan for a live overlay (search snippet only). — [DebugBear](https://debugbear.com/blog/measuring-react-app-performance); [react-scan](https://github.com/aidenybai/react-scan)
- A benchmark author cautions that CPU throttling on a fast laptop "applies to this machine, not a phone". — [LogRocket](https://blog.logrocket.com/react-markdown-alternatives-benchmarking-3-streaming-renderers/)

### Inferences
- Minimal instrumentation with zero behaviour change: in a dev/lab flag, call `onINP(console.log, { reportAllChanges: true })` from the attribution build and log `interactionTarget`, the three sub-parts and `longestScript`. High `inputDelay` means something else was running (streaming, rAF loops, timers); high `processingDuration` means the handler plus React render; high `presentationDelay` means style/layout/paint/compositing (blur, large DOM, layers).
- Long frames with no script entries during idle scrolling point at CSS/compositing (section 5) rather than React.
- A fixed interaction script gives comparable before/after numbers: switch each tab, open a book, type in a filter, send a chat message and scroll during streaming, switch theme, open a Radix dialog. Record under 4x (ideally 6x) CPU throttling at the project's phone viewport.
- Lighthouse's default navigation mode measures page load, not interaction, and reports TBT rather than INP; for a signed-in SPA the useful modes are timespan/user-flow runs or manual Performance-panel recordings. (From prior knowledge; not sourced in this pass.)
- Since all LoAF and most DevTools evidence is Chromium only, and several fixes above (backdrop-filter, momentum scrolling, find-in-page with `content-visibility`) are WebKit-sensitive, an iPhone pass is required before calling anything verified.

### Gaps
- Lighthouse limitations for SPAs behind login were not sourced in this pass.
- Chrome DevTools Performance panel features as of late 2026 (live INP view, CPU throttling calibration) were not read; some 2026 blog claims about DevTools versions looked unreliable.
- No source read on measuring on real iOS devices (Safari Web Inspector timelines).
