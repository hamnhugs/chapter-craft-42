# JavaScript bundle size reduction and code splitting (Vite 5 + Rollup + React 18 + TS SPA)

Researcher's note on reliability: Vite/Rollup/React/V8/Rolldown/culori/zod/lucide official pages were fetched and read. Library-specific size numbers for recharts, three, react-markdown, supabase-js and date-fns came mostly from search-result summaries of forum threads and package metadata, not from pages I read in full; they are flagged where used. Anything in "Inferences" is my reasoning or background knowledge and was NOT verified against a source in this session. No build of the app itself was run; every "expected saving" for this app is unmeasured.

Context numbers given by the coordinator (not verified by me): main chunk 2.14 MB / 673 kB gzip; manualChunks object for react/react-dom/react-router-dom, @supabase/supabase-js, pdfjs-dist+react-pdf, @sparkjsdev/spark; Index and Auth statically imported.

---

## 1. Best practices for React.lazy / dynamic import() splitting of heavy panels, dialogs and tabs, including preloading so it never feels slower

### Takeaway
Split at the component boundary with module-scope `React.lazy(() => import(...))` wrapped in `<Suspense>`, and start the same `import()` early (hover/focus/pointerdown, idle time, or right after first paint) so the chunk is already in the module cache when the user acts. React caches the load promise, and the browser caches the module, so a warm-up `import()` and the later `lazy` render share one fetch.

### Cited Findings
- `lazy` must be declared at module top level: "Do not declare `lazy` components inside other components ... This will cause all state to be reset on re-renders." — [React docs: lazy](https://react.dev/reference/react/lazy)
- Load timing and caching: "React will not call `load` until the first time you attempt to render the returned component ... Both the returned Promise and the Promise's resolved value will be cached, so React will not call `load` more than once. If the Promise rejects, React will `throw` the rejection reason for the nearest Error Boundary to handle." — [React docs: lazy](https://react.dev/reference/react/lazy)
- The lazily loaded module must expose the component as `default`. — [React docs: lazy](https://react.dev/reference/react/lazy)
- While loading, rendering the component suspends and the nearest `<Suspense fallback>` shows; once loaded it is cached and later renders show no loading state. — [React docs: lazy](https://react.dev/reference/react/lazy)
- The React docs page for `lazy` does not cover preloading at all. — [React docs: lazy](https://react.dev/reference/react/lazy)
- `react-lazy-with-preload` wraps `React.lazy()` and adds a `preload()` method that loads the component before first render; `preload()` returns a Promise and is idempotent (same Promise instance on repeat calls). — [react-lazy-with-preload README](https://www.npmjs.com/package/react-lazy-with-preload) (via search summary, README not read in full)
- In a Vite build, a code-split dynamic import is rewritten with a preload step so that the chunk's shared dependencies are fetched in parallel with it rather than discovered after it arrives: "Vite automatically rewrites code-split dynamic import calls with a preload step" so that when chunk A is requested, common chunk C is "fetched in parallel". — [Vite 5 docs: Features, Build Optimizations](https://v5.vite.dev/guide/features)
- CSS for an async chunk is extracted to its own file and loaded with the chunk: "Vite automatically extracts the CSS used by modules in an async chunk and generates a separate file for it." — [Vite 5 docs: Features](https://v5.vite.dev/guide/features)
- Vite's dynamic-import variable support only covers one directory level ("variables only represent file names one level deep"); `import.meta.glob` matches are "by default lazy-loaded via dynamic import and will be split into separate chunks during build." — [Vite 5 docs: Features](https://v5.vite.dev/guide/features)
- V8's guidance on chunk sizing: split bundles that exceed roughly 50–100 kB; V8 streams (parses/compiles off the main thread) scripts once it has seen at least 30 kB. — [V8 blog: The cost of JavaScript in 2019](https://v8.dev/blog/cost-of-javascript-2019)
- Dynamic imports in Vite were historically not tree-shaken, because Vite wraps them as `__vitePreload(() => import(...))` and "rollup fails to analyze this" (maintainer sapphi-red). All exports of the dynamically imported module were kept even if one was used. Issue closed as completed 6 June 2024 via PR #14221. Earlier workaround: a small facade file that statically re-exports only the needed symbols, and dynamically import the facade. — [vitejs/vite #14145](https://github.com/vitejs/vite/issues/14145)

### Inferences
(Patterns below are my synthesis; no single source documents them together. The search found no authoritative write-up combining `lazy` + hover + `requestIdleCallback` for Vite.)

- Minimal no-dependency pattern that keeps one shared promise for both warm-up and render:
  ```ts
  // lazyWithPreload.ts
  import { lazy, type ComponentType } from 'react';
  export function lazyWithPreload<T extends ComponentType<any>>(
    factory: () => Promise<{ default: T }>,
  ) {
    let p: Promise<{ default: T }> | undefined;
    const load = () => (p ??= factory());
    return Object.assign(lazy(load), { preload: load });
  }
  // usage (module scope)
  export const SettingsDialog = lazyWithPreload(() => import('./SettingsDialog'));
  // <button onPointerEnter={SettingsDialog.preload} onFocus={SettingsDialog.preload}
  //         onPointerDown={SettingsDialog.preload} onClick={open}>
  ```
  On touch devices there is no hover, so `onPointerDown`/`onTouchStart` (fires ~100 ms or more before `click`) plus an idle warm-up is what removes the delay on phones.
- Idle warm-up after first paint, in priority order, without competing with startup:
  ```ts
  const idle = (cb: () => void) =>
    'requestIdleCallback' in window
      ? requestIdleCallback(cb, { timeout: 3000 })
      : setTimeout(cb, 1500);            // Safari has historically lacked rIC
  idle(() => { ReaderPanel.preload(); idle(() => ChatPanel.preload()); });
  ```
  Consider skipping idle warm-up when `navigator.connection?.saveData` is true. This changes network timing only, not behaviour.
- Because the Vite wrapper (`__vitePreload`) injects `<link rel="modulepreload">` for a dynamic chunk's dependency chunks and CSS before calling `import()`, calling the real `import()` for warm-up is preferable to hand-writing modulepreload links: hashed file names are handled for you and the module is also evaluated-ready.
- To make a split invisible: (a) put the `<Suspense>` boundary tightly around the lazy part so the rest of the page stays interactive; (b) give the fallback the same dimensions as the loaded content to avoid layout shift; (c) for a tab/dialog the user opens by click, wrap the state change in `startTransition` so React keeps the old UI on screen instead of flashing a fallback while the (usually already warm) chunk resolves. `startTransition` keeping already-revealed content visible is documented React behaviour, but I did not fetch that page in this session.
- A chunk load can fail after a redeploy (old HTML asking for a hashed file that no longer exists). An error boundary around lazy content, or a one-time reload on `vite:preloadError`, preserves behaviour. Vite emits a `vite:preloadError` window event for this; I did not re-verify the docs page this session.
- For this app specifically, the highest-value splits are probably: the two statically imported pages (Index, Auth) as lazy routes with Auth/Index warmed by whichever the session state predicts; and every feature that pulls three / react-force-graph-3d, recharts, jspdf, jszip, react-markdown, @huggingface/transformers, quickjs-emscripten, acorn, culori into panels the user has to open. Auth is the cheap win: a signed-in user never needs the Auth page code and a signed-out user never needs Index.
- Non-component heavy code (jspdf, jszip, acorn, quickjs, transformers) does not need `React.lazy`; a plain `const { jsPDF } = await import('jspdf')` inside the event handler that uses it is enough and does not change behaviour beyond the first-use delay, which idle warm-up removes.

### Gaps
- No source found with measured interaction-latency numbers for hover/idle preloading of lazy chunks.
- React docs on `startTransition` + Suspense and Vite's `vite:preloadError` docs were not fetched this session; treat those two points as needing a quick check.
- Whether the PR that closed #14145 shipped in the exact Vite 5.x minor the app uses was not verified (closed June 2024; check `vite --version` against the changelog). If the app is on an older 5.x, `const { x } = await import('./big')` keeps all of `./big`'s exports.

---

## 2. Vite 5 modulepreload for dynamic-import chunks, manualChunks pitfalls, and the "dynamic import will not move module into another chunk" warning

### Takeaway
Vite 5 emits `<link rel="modulepreload">` in index.html for the entry and everything it statically imports, and wraps each dynamic import in a helper that preloads that chunk's static dependencies at call time. manualChunks (object or function) drags each named module's whole dependency subtree into the manual chunk, which is the standard way lazy-only code ends up statically linked from the entry (and therefore preloaded at startup). The "will not move module" warning means a module is reachable by a static import in the same chunk as the code that dynamically imports it, so the `import()` splits nothing.

### Cited Findings
- "Vite automatically generates `<link rel="modulepreload">` directives for entry chunks" (and their direct imports). — [Vite 5 docs: Features](https://v5.vite.dev/guide/features)
- `build.modulePreload` default is `{ polyfill: true }`: "By default, a module preload polyfill is automatically injected." Disable only the polyfill with `{ polyfill: false }`. — [Vite 5 docs: build options](https://v5.vite.dev/config/build-options)
- `build.modulePreload.resolveDependencies` (experimental) is called for each dynamic import and each chunk imported by entry HTML, with signature `(url: string, deps: string[], context: { hostId: string, hostType: 'html' | 'js' }) => string[]`; returning a filtered list controls what gets preloaded:
  ```js
  modulePreload: {
    resolveDependencies: (filename, deps, { hostId, hostType }) => deps.filter(condition),
  }
  ```
  — [Vite docs: build options](https://vite.dev/config/build-options) (current docs page, v8; same option exists in v5)
- `modulePreload: false` does not remove the wrapper: users report "every dynamic import is still wrapped with `__vitePreload()` calls" and CSS dependencies of dynamic imports are still injected. Maintainer bluwy: Vite cannot drop `__vitePreload` because the dependency list is only known in `generateBundle`, after chunking; overhead with empty deps is small. Issue still open as an enhancement. — [vitejs/vite #13952](https://github.com/vitejs/vite/issues/13952)
- Rollup `manualChunks` object form: "each property represents a chunk that contains the listed modules and all their dependencies" (dependencies not already in another manual chunk). Listed names also catch deep imports (`lodash: ['lodash']` captures `lodash/get`). — [Rollup configuration options](https://rollupjs.org/configuration-options/)
- Rollup `manualChunks` function form: "If a string is returned, the module and all its dependencies will be added to the manual chunk with the given name"; returning nothing leaves the module to default chunking. The function gets `{ getModuleInfo, getModuleIds }`, exposing `importers` and `dynamicImporters` so chunking can be made aware of lazy boundaries. — [Rollup configuration options](https://rollupjs.org/configuration-options/)
- Rollup warns that "manual chunks can change the behaviour of the application if side effects are triggered before" the modules are used (execution order can change). — [Rollup configuration options](https://rollupjs.org/configuration-options/)
- Rollup has `output.onlyExplicitManualChunks` for stricter behaviour (do not merge dependencies into the manual chunk); the docs say it will be the default in Rollup 5. — [Rollup configuration options](https://rollupjs.org/configuration-options/) (as summarised from the fetched page; availability depends on the Rollup version bundled with the app's Vite, which I did not check)
- `output.hoistTransitiveImports` (default true): "transitive imports of entry chunks will be added as empty imports to the entry chunks". — [Rollup configuration options](https://rollupjs.org/configuration-options/)
- `output.inlineDynamicImports` inlines dynamic imports into one bundle, and a dynamically-imported-only module then runs immediately, changing execution order. — [Rollup configuration options](https://rollupjs.org/configuration-options/)
- A reported real-world instance of the pitfall: a helper imported by the main chunk pulled lazy code in, and the author had to move the helper into the vendor bundle. — [kowalczyk.info TIL: Vite/Rollup manualChunks](https://blog.kowalczyk.info/til-vite-rollup-manualchunks.html) (via search summary)
- Since Vite 2.9, Vite no longer modifies `manualChunks` by default (vendor splitting requires `splitVendorChunkPlugin` or own config). — [vitejs/vite #7264](https://github-redirect.dependabot.com/vitejs/vite/issues/7264) (via search summary)
- The warning is produced by Vite's build reporter (`renderChunk` in `reporter.ts`), added for issue #12850. It fires for a module in a chunk when: the module has at least one static importer AND at least one dynamic importer, AND at least one of its dynamic importers is in the same chunk. Only direct dynamic imports are checked. The message names the module and lists its dynamic and static importers and ends "dynamic import will not move module into another chunk." — [vitejs/vite commit 127c334](https://github.com/vitejs/vite/commit/127c334)
- The check is skipped when `inlineDynamicImports` is true (PR #13970), and warnings for ineffective dynamic imports of node_modules were removed (PR #13884). — [vitejs/vite commit 7a77aaf](https://redirect.github.com/vitejs/vite/commit/7a77aaf); [vitejs/vite PR #13884](https://redirect.github.com/vitejs/vite/pull/13884)

### Inferences
- Resolving the warning: it is informational, not a bug, but it marks a split that silently is not happening. Fix by making every import of that module dynamic (find the static importers listed in the message and convert or remove them), or by moving the part that is needed statically into a separate small module so the heavy part has only dynamic importers. A common hidden static importer is a barrel `index.ts` that re-exports the lazy module, or a shared types/constants file that lives in the same module as the heavy component. `import type` is erased and never counts.
- Because node_modules warnings were removed, a library that is both statically and dynamically imported produces NO warning. For the listed heavy deps, verify in the analyzer rather than trusting a clean build log.
- How the current manualChunks object can hurt this app: `{ pdf: ['pdfjs-dist','react-pdf'] }` etc. forces those packages and their unique dependencies into named chunks. If any module in a named chunk is also needed by the entry (for example a small shared dependency that Rollup assigns to the manual chunk because it is a dependency of a listed module), the entry gets a static `import` of that whole chunk, index.html gets a modulepreload for it, and the "lazy" library downloads on every page load. Check: open `dist/index.html` and list the `<link rel="modulepreload">` tags and the `import` statements at the top of the entry chunk; any heavy lazy library appearing there is the bug.
- Safer rules of thumb for manualChunks in a lazy-heavy SPA:
  1. Only name chunks for code that is needed at startup anyway (react, react-dom, router, supabase, react-query). Naming these is for cache stability, not size.
  2. Do NOT list lazy-only libraries (pdfjs, three, spark, recharts, jspdf). Left alone, Rollup already puts a dynamically imported library in its own async chunk, and shares common code correctly.
  3. Avoid a catch-all `if (id.includes('node_modules')) return 'vendor'`; it merges every lazy library into a startup chunk.
  4. If using the function form, match on exact package path segments (`/node_modules/react/`, `/node_modules/react-dom/`, `/node_modules/scheduler/`) — `id.includes('react')` also matches react-markdown, react-pdf, react-force-graph-3d, lucide-react, etc.
  5. Keep react and react-dom (and scheduler) in the same chunk to avoid circular chunk imports.
- `resolveDependencies` can be used to stop over-eager HTML preloads without changing chunking, e.g. `hostType === 'html' ? deps.filter(d => !/pdf|three|spark/.test(d)) : deps`, but if the entry really statically imports that chunk it will still be fetched (just later, as a waterfall), so fixing the import graph is the real fix.
- The modulepreload polyfill is only needed by browsers without native modulepreload (Safari before 17, Firefox before 115 — my recollection, not verified this session). Dropping it saves well under 1 kB; low value and it changes loading on those old browsers, so leave it.

### Gaps
- I did not obtain the verbatim full warning string from the commit page (only its closing clause and emission conditions were confirmed). From memory it reads "(!) X is dynamically imported by Y but also statically imported by Z, dynamic import will not move module into another chunk." — unverified wording.
- No authoritative Vite doc page explains the manualChunks-pulls-lazy-code-into-entry pitfall; evidence is Rollup's documented semantics plus anecdotal posts.
- Whether `onlyExplicitManualChunks` exists in the Rollup 4.x version bundled with the app's Vite 5 was not checked.

---

## 3. Library-specific tree-shaking problems and lighter import paths

### Takeaway
Of the listed libraries, the confirmed structural problems are culori (default entry registers every colour space, defeating tree-shaking; `culori/fn` fixes it), three.js (WebGLRenderer keeps a ~350–400 kB minified floor regardless of imports), and class-based clients like supabase-js and classic zod (method-chained/class APIs cannot be pruned). lucide-react, date-fns v3 and recharts 3 are tree-shakable with named imports; for them and for the rest the remedy is lazy-loading the feature that uses them, not a different import path.

### Cited Findings

**lucide-react**
- Official docs: "Tree-shakable – Only the icons you import are included in your final bundle." Current major is v1 (docs have a v0→v1 migration page); the app is on 0.462. — [Lucide docs: lucide-react](https://lucide.dev/guide/packages/lucide-react)
- `DynamicIcon` (from `lucide-react/dynamic`) is for icon names known only at runtime; the docs say to import icons directly for static use, and note that with it all icons are imported at build time and build time increases. The older `dynamicIconImports` was moved to its own subpath because of startup problems with esbuild-based tools (Remix, Vite). — [Lucide: dynamic icon component](https://lucide.dev/guide/react/advanced/dynamic-icon-component) (via search summary)
- A blog post reports Vite does not tree-shake lucide-react in dev mode (dev-only cost, not production). — [JavaScript in Plain English: Tree shaking lucide-react with Vite and Vitest](https://javascript.plainenglish.io/tree-shaking-lucide-react-icons-with-vite-and-vitest-57bf4cfe6032) (via search summary)
- A secondary write-up claims Lucide 1.0 cut size by about 32% ("11.4 MB to around 1 MB gzipped"); the search tool flagged this as unverified and the figures look garbled (package size, not app bundle). Do not rely on it. — [dev.to: Lucide 1.0](https://dev.to/davekurian/lucide-10-removes-brand-icons-and-optimizes-bundle-size-for-millions-of-projects-3n96)

**date-fns 3**
- v3 exports every function as a named export (ESM-first). — [date-fns blog: v3 is out](https://blog.date-fns.org/v3-is-out/) (via search summary)
- Historical (v2-era) issues report locale index files pulling in every locale; these predate v3 and may not apply. — [date-fns issue #2207](https://github-redirect.dependabot.com/date-fns/date-fns/issues/2207) (via search summary)

**recharts 3**
- recharts 3.8.1 package.json declares `sideEffects: false` and depends on `es-toolkit`, `@reduxjs/toolkit`, `reselect`, `immer`, with `react-redux` as a peer. — [recharts 3.8.1 package.json](https://cdn.jsdelivr.net/npm/recharts@3.8.1/package.json) (via search summary)
- recharts 3.9.0 release notes: added focused tree-shaking tests to see which components end up in the final bundle, removed some unnecessary loops, and added two bundle-size example pages to the website. — [recharts 3.9.0 release notes](https://newreleases.io/project/npm/recharts/release/3.9.0) (via search summary)

**three.js (and react-force-graph-3d, @sparkjsdev/spark)**
- Forum consensus: WebGLRenderer is the obstacle; "almost all its constructs are hard wired into webglrenderer". A benchmark of `three/src` import of Scene + WebGLRenderer: 722 K unminified, 379 K minified (terser), same as WebGLRenderer alone. — [three.js forum: Tree Shaking Three.js](https://discourse.threejs.org/t/tree-shaking-three-js/1349?page=3) (via search summary; old thread)
- A Vite + React Three Fiber user reported three at 500+ KiB pre-gzip and concluded "in practice three does not tree shake, efficiently at least". — [three.js forum: Vite/Rollup doesn't tree shake ThreeJS when using R3F](https://discourse.threejs.org/t/vite-rollup-doesnt-tree-shake-threejs-when-using-r3f/68277) (via search summary)
- The `three-minifier` plugin claims Rollup 576K → 354K on a WebGLRenderer-only example (plugin's own claim). — [three-minifier](https://classic.yarnpkg.com/en/package/@yushijinhun/three-minifier-common) (via search summary)
- Duplicate-three hazard: full three can be added a second time when `three/examples/jsm` modules import from `three/build/three.module.js` while app code imports elsewhere. — [three.js forum: Tree Shaking Three.js](https://discourse.threejs.org/t/tree-shaking-three-js/1349) (via search summary)

**culori**
- The default `culori` import "comes with the full set of color spaces and functions"; colour-space initialisation blocks tree-shaking so "the entire Culori library is bundled regardless of what you're actually using." — [Culori guide: tree-shaking](https://culorijs.org/guides/tree-shaking/)
- `culori/fn`: "none of the color spaces are pre-registered"; register what you need:
  ```js
  import { useMode, modeRgb } from 'culori/fn';
  const rgb = useMode(modeRgb);
  ```
  The page gives no size numbers. — [Culori guide: tree-shaking](https://culorijs.org/guides/tree-shaking/)

**zod**
- Zod's docs: for a single boolean schema bundled with Rollup, Zod Mini is ~2.12 kB gzip vs 5.91 kB for regular Zod 4; with a small object schema 4.0 kB vs 13.1 kB (64% reduction). Mini uses a functional, tree-shakable API because method-chained APIs are hard to prune. The docs recommend regular Zod unless bundle constraints are uncommonly strict. — [Zod docs: Zod Mini](https://zod.dev/packages/mini) (via search summary)
- Speakeasy reports Zod v4 mini at ~10 kB min+gzip in their SDK context vs ~20 kB for Zod v3. — [Speakeasy: Zod v4](https://www.speakeasy.com/blog/release-zod-v4) (via search summary)

**@supabase/supabase-js**
- A long-standing feature request states tree-shaking is not possible because `SupabaseClient` is class-based; maintainers deferred it (2022, may be outdated). — [supabase-js tree-shaking issue (mirror)](https://lightrun.com/answers/supabase-supabase-js-tree-shaking) (via search summary)
- supabase-js is a wrapper over separate clients (auth/gotrue, postgrest, realtime, storage, functions). Recent versions (2.97+) add a `@supabase/supabase-js/tracing` subpath so OpenTelemetry code stays out of the main bundle. — [supabase-js README 2.97.0](https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.97.0/README.md) (via search summary)
- The Vite/Rollup `UNUSED_EXTERNAL_IMPORT` warning from supabase is a false positive that does not affect tree-shaking or size. — [Supabase troubleshooting](https://supabase.com/docs/guides/troubleshooting/unused-external-import-warning-vite-rollup)

**react-markdown 10 + remark/rehype**
- No measured size found. One third-party wrapper package estimates 100–200 kB for a lazy react-markdown chunk (its own estimate, not a measured build). — [pkgstats: @object-ui/plugin-markdown](https://www.pkgstats.com/pkg:@object-ui/plugin-markdown) (via search summary; weak source)

**Barrel files generally**
- Vite's performance guide recommends importing APIs directly from source files rather than through barrel files (the stated cost there is dev-server requests, with issue #8237 for background). — [Vite docs: Performance](https://vite.dev/guide/performance)

### Inferences
- lucide-react: with named imports (`import { Book } from 'lucide-react'`) production output already contains only used icons, so there is no size win from per-icon paths in production. What does break it: `import * as Icons from 'lucide-react'`, `import { icons } from 'lucide-react'`, or `DynamicIcon`/`dynamicIconImports` used for a name-to-icon lookup. Grep for those three patterns; if a runtime name→icon map is needed, replace it with an explicit map of only the icons actually reachable (identical behaviour if the set is closed) or lazy-load the full map. Upgrading 0.462 → 1.x is a behaviour-risk change (brand icons removed in 1.0 per the dev.to write-up) and not needed for size.
- date-fns 3: named imports from `'date-fns'` tree-shake under Rollup; import locales as `import { enUS } from 'date-fns/locale/en-US'` (or named from `date-fns/locale`) — only an `import * as locales` pulls all. Expect date-fns to be small in the analyzer; if it is not, look for a namespace import.
- recharts 3: tree-shakable but has a large fixed core (redux toolkit, immer, reselect, d3-scale/shape/interpolate, es-toolkit). From background knowledge a single chart type typically lands in the low hundreds of kB minified — unverified this session. The lever is `React.lazy` on the component(s) that render charts so recharts is absent from the entry; no lighter import path exists.
- three / react-force-graph-3d / spark: treat three as an indivisible ~0.5–0.7 MB minified block (three 0.184 is larger than the versions in the cited threads; unverified) and make sure (1) every consumer of three is behind a dynamic import, (2) only one copy of three is bundled — add `resolve.dedupe: ['three']` and check the analyzer for two `three.module.js`/`three.core.js` entries, since react-force-graph-3d (via 3d-force-graph / three-render-objects) and spark each depend on three, (3) all three consumers land in async chunks that share one three chunk rather than each inlining it. Rollup does (3) automatically when three is left out of manualChunks. `three-minifier` rewrites imports and mangles; skip it under a "no behaviour change" constraint.
- culori: switching `import { ... } from 'culori'` to `'culori/fn'` plus explicit `useMode(modeX)` calls for exactly the colour spaces the app parses/converts is behaviour-preserving ONLY if every mode the code can reach at runtime is registered — including modes reached through `parse()` of user-supplied CSS strings (the guide's CSS subset example registers about a dozen modes). Safe approach: register the CSS set from the guide, then add any others named in the code. If culori is used only in one feature (e.g. theme tooling), lazy-loading that feature is the zero-risk alternative.
- zod: moving to `zod/mini` is an API rewrite, not an import swap; not worth it. If the app is on zod 3, it is roughly 13–20 kB gzip in one piece regardless of usage. Leave it; ensure it is not duplicated (zod 3 and 4 both present via dependencies) with the analyzer.
- supabase-js: no lighter path that preserves `createClient()` behaviour. It is needed at startup for auth, so keep it in its own startup chunk for caching. Replacing it with individual `@supabase/postgrest-js` / `auth-js` clients changes wiring and is out of scope.
- react-markdown: the unified/remark/micromark/mdast/hast stack is many small ESM packages; lazy-load the component that renders markdown (and with it remark-gfm, rehype plugins, and any syntax highlighter, which is usually the largest part). If markdown is on the first screen (chat messages), keep it but split the highlighter/math plugins.
- Other listed dependencies, from background knowledge and unverified this session:
  - `@huggingface/transformers` pulls in onnxruntime-web (JS glue is hundreds of kB; wasm binaries are separate assets). It must be behind `await import()` at the point of use, ideally inside a Web Worker module so parse/compile is off the main thread.
  - `quickjs-emscripten` ships several wasm variants; the JS loader plus an inlined/base64 variant can be large. Dynamic import at first use; check that only one variant is bundled.
  - `acorn` (~100+ kB minified), `jspdf` (~300+ kB minified; it also soft-depends on html2canvas and dompurify via dynamic imports, which appear as separate chunks), `jszip` (~100 kB minified, CommonJS so not tree-shakable): all are action-triggered — `await import()` inside the handler.
  - `pdfjs-dist`: the worker should be loaded via `new URL('pdfjs-dist/build/pdf.worker.min.mjs', import.meta.url)` so it is a separate asset, and react-pdf should only be reachable through a lazy component.
  - Radix UI, cmdk, sonner, @tanstack/react-query: per-component packages, tree-shake fine, typically needed at startup. cmdk (command palette) and rarely used Radix dialogs can go behind lazy with pointerdown/idle warm-up.

### Gaps
- No measured, current (2026) min+gzip numbers were found for recharts 3, three 0.184, react-markdown 10 + plugins, supabase-js 2.x, jspdf, jszip, acorn, @huggingface/transformers, or quickjs-emscripten. The analyzer output of the real build is the only reliable source; bundlephobia-style figures were not retrieved.
- No source confirmed a `lucide-react/icons/<name>` production import path or any production size benefit from it.
- date-fns v3 locale tree-shaking under Rollup was not confirmed by a v3-specific source.
- Whether react-force-graph-3d and @sparkjsdev/spark share the app's single three instance or bundle their own was not researched; check `npm ls three`.

---

## 4. Vite build options that affect output size and startup time

### Takeaway
Options move output size by low single-digit percent at most; none approaches what removing a library from the entry achieves. The documented, measured trade-off is minifier choice (esbuild is 20–40x faster than terser for 1–2% worse compression); raising `build.target` from Vite 5's 2020-era default removes down-levelling helpers but no source quantifies it.

### Cited Findings
- Vite 5 `build.target` default is `'modules'`, replaced with `['es2020', 'edge88', 'firefox78', 'chrome87', 'safari14']`. — [Vite 5 docs: build options](https://v5.vite.dev/config/build-options)
- Vite 8 default is `'baseline-widely-available'` = `['chrome111', 'edge111', 'firefox114', 'safari16.4', 'ios16.4']`; `'esnext'` does minimal transpiling. — [Vite docs: build options](https://vite.dev/config/build-options)
- Vite 5 `build.minify` default `'esbuild'`: "The default is esbuild which is 20 ~ 40x faster than terser and only 1 ~ 2% worse compression." — [Vite 5 docs: build options](https://v5.vite.dev/config/build-options)
- Vite 8 `build.minify` default is `'oxc'`: "30 ~ 90x faster than terser and only 0.5 ~ 2% worse compression"; `'esbuild'` is deprecated there. — [Vite docs: build options](https://vite.dev/config/build-options)
- `build.cssCodeSplit` default true: "CSS imported in async JS chunks will be preserved as chunks and fetched together when the chunk is fetched"; false puts all CSS in one file. — [Vite 5 docs: build options](https://v5.vite.dev/config/build-options)
- Vite 5 `build.cssMinify` defaults to the same as `build.minify` (esbuild); `'lightningcss'` is optional. In Vite 8 Lightning CSS is the default CSS minifier. — [Vite 5 docs](https://v5.vite.dev/config/build-options); [Vite docs](https://vite.dev/config/build-options)
- `build.chunkSizeWarningLimit` default 500 kB, compared against uncompressed chunk size. `build.reportCompressedSize` default true; disabling only speeds the build. `build.sourcemap` default false; `'hidden'` generates maps without the comment in output files. — [Vite 5 docs: build options](https://v5.vite.dev/config/build-options); [Vite docs: build options](https://vite.dev/config/build-options)
- esbuild `drop` can remove `console` and `debugger`; `pure` marks named calls as removable if their result is unused; `legalComments` accepts `'none' | 'inline' | 'eof' | 'linked' | 'external'`. No source found gives measured savings for any of them. — [esbuild FAQ / API](https://esbuild.github.io/faq/) (via search summary)
- Vite 8 `build.license: true` writes `.vite/license.md` listing bundled dependency licences (default false). — [Vite docs: build options](https://vite.dev/config/build-options)
- One (weak) benchmark reported gzipped output varying by less than 2% across test cases between Vite 6 and plain esbuild. — [dev.to benchmark](https://dev.to/johalputt/benchmark-vite-60-vs-esbuild-021-for-frontend-bundling-80-faster-with-esbuild-for-2026-2jaf) (via search summary; low reliability)

### Inferences
- `build.target`: Vite 5's default lowers syntax newer than ES2020 for Chrome 87/Safari 14 (e.g. class fields/private methods, logical assignment, top-level await handling, some optional-chaining edge cases for Safari bugs). Setting `build.target: 'es2022'` (or the Baseline list Vite 8 uses) removes those transforms and helper functions. It preserves behaviour only for browsers that support the target, so it is a support-matrix decision: Safari/iOS < 16.4 and Chrome < 111 would break under the Baseline list. Expected size effect is small (my estimate: ~1% or less, unmeasured); three.js and pdfjs use class fields heavily so the effect is largest there. pdfjs-dist 4+ already requires a modern target (top-level await) — verify what the app currently sets.
- `minify: 'terser'` buys the documented 1–2% (roughly 10–40 kB raw on 2.14 MB) for a much slower build and needs `terser` installed. Fine as a last step; never a substitute for splitting.
- `esbuild.drop: ['console', 'debugger']` is NOT behaviour-preserving in the strict sense (removes console output, and any side effects inside console arguments). `esbuild.pure: ['console.debug', 'console.log']` has the same caveat. `esbuild.legalComments: 'none'` strips licence banners (bytes saved are small; some licences require the notice to be distributed — `'external'`/`'linked'` moves them to a separate file instead).
- `cssCodeSplit` should stay true: lazy panels then carry their own CSS. With Tailwind most CSS is one global file anyway.
- `resolve.dedupe: ['react', 'react-dom', 'three']` prevents duplicate copies when nested dependencies resolve their own; verify with `npm ls` first — it only matters if duplicates exist.
- `build.sourcemap: 'hidden'` (or true only for an analysis build) adds no bytes to shipped JS but is required for the accurate analyzers in section 5.
- `@vitejs/plugin-react-swc` vs `plugin-react` has no meaningful effect on output size (both emit the automatic JSX runtime; minification is esbuild's job) — background knowledge, unverified.
- Serving matters as much as these flags: 673 kB gzip would be roughly 15–20% smaller again with Brotli, which Vercel and most static hosts apply automatically — background knowledge, unverified for this host.

### Gaps
- No source found with before/after numbers for `build.target` changes, `esbuild.drop`, `pure`, `legalComments`, `cssCodeSplit`, or `dedupe`.
- The Vite 5 docs do not state what plain `modulePreload: false` does; the issue thread (section 2) is the only evidence.
- I did not verify the esbuild benchmark page that the "1–2%" claim links to.

---

## 5. Analysing a bundle, and JS parse/compile cost on mid-range Android

### Takeaway
Use a treemap built from the real production build with source maps (rollup-plugin-visualizer, vite-bundle-analyzer or Sonda) and read it per chunk, starting with the entry chunk and whatever index.html modulepreloads. On device cost: V8's own guidance is that download and execution now dominate over parse/compile, that mid-range phones run the same JS 3–4x slower than a flagship (6x+ on low-end), and that bundles should be split at 50–100 kB; I found no reliable per-100 kB millisecond figure.

### Cited Findings
- Sonda's maintainers claim higher accuracy because it analyses the final source maps rather than intermediate bundler data, which "lead[s] to inaccuracies such as overestimated sizes"; it requires source maps to be enabled and notes some Rollup plugins do not emit them by default. — [Sonda: what makes Sonda accurate](https://sonda.pages.dev/blog/what-makes-sonda-accurate); [Sonda GitHub](https://github.com/filipsobol/sonda) (via search summary; self-reported)
- vite-bundle-analyzer also depends on source maps for accurate sizes, positions itself as fast/minimal versus Sonda, and flags that Rolldown support may affect accuracy. — [vite-bundle-analyzer Q&A](https://raw.githubusercontent.com/nonzzz/vite-bundle-analyzer/HEAD/Q&A.md) (via search summary)
- rollup-plugin-visualizer visualises which modules take space in a Rollup bundle. — [rollup-plugin-visualizer](https://www.npmjs.com/rollup-plugin-visualizer) (via search summary)
- No independent head-to-head accuracy comparison of the three tools was found. — (search result, same sources as above)
- "In 2019, the dominant costs of processing scripts are now download and CPU execution time." — [V8 blog: The cost of JavaScript in 2019](https://v8.dev/blog/cost-of-javascript-2019)
- Device gap: Reddit's JavaScript takes 3–4x longer on a median phone (Moto G4) than on a Pixel 3, and over 6x on a low-end Alcatel 1X. — [V8 blog](https://v8.dev/blog/cost-of-javascript-2019)
- Streaming: V8 starts streaming parse once it has at least 30 kB; streamed parse/compile runs on a worker thread. V8 cut main-thread parse/compile work by 40% on average (81% max, YouTube); raw parse speed doubled since Chrome 60. — [V8 blog](https://v8.dev/blog/cost-of-javascript-2019)
- Code caching applies on repeat visits (kicks in if the first two visits are within 72 hours); service-worker caching can enable eager code caching. Avoid large inline scripts (parsed on the main thread). — [V8 blog](https://v8.dev/blog/cost-of-javascript-2019)
- Guidance: split bundles above ~50–100 kB; on mobile ship much less script because of network, memory and CPU. For data objects of 10 kB+, `JSON.parse` of a string is about 1.7x as fast as an object literal. — [V8 blog](https://v8.dev/blog/cost-of-javascript-2019)

### Inferences
- Practical workflow for this app:
  1. Analysis build: `build.sourcemap: true` plus one analyzer, e.g.
     ```ts
     import { visualizer } from 'rollup-plugin-visualizer';
     plugins: [react(), process.env.ANALYZE && visualizer({
       filename: 'dist/stats.html', template: 'treemap', gzipSize: true, brotliSize: true, sourcemap: true,
     })]
     ```
     (`sourcemap: true` makes visualizer size modules from the minified output via source maps instead of pre-minification input — option name from memory, check the README.)
  2. Read in this order: (a) `dist/index.html` modulepreload list = what every visitor downloads before first render; (b) the entry chunk's treemap — every node_modules box there is a candidate to lazy-load; (c) duplicate packages (two three, two zod, two copies of a d3 module); (d) large app-code folders in the entry that belong to a panel/dialog/tab.
  3. After each change, compare `vite build` gzip column for the entry chunk and re-check (a). Track "JS needed for first render" (entry + its static imports), not total dist size — total size will stay about the same or grow slightly with splitting.
  4. `source-map-explorer dist/assets/index-*.js` is a quick second opinion on a single chunk; it also works purely from source maps.
  5. Chrome DevTools Coverage tab on first load shows the fraction of shipped bytes actually executed at startup — a direct list of what to defer. Performance panel with 4x CPU throttle (roughly a mid-range Android) shows "Evaluate script"/"Compile code" time per chunk.
- Reading the V8 findings for a 2.14 MB main chunk: because the file is far over 30 kB it is streamed and parsed off-thread, so the main-thread cost is mostly top-level evaluation of all modules (every module body in the chunk runs at startup, including three/recharts/etc. initialisers if they are in it) plus download (673 kB gzip is several seconds on a slow 4G link). Moving a library to an async chunk removes both its download and its top-level evaluation from startup, which is why splitting beats minifier tuning.
- A commonly quoted rule of thumb (Addy Osmani's "Cost of JavaScript" talks, 2017–2018) is on the order of ~1 ms of parse/compile per kB of minified JS on a mid-range phone, i.e. ~100 ms per 100 kB. I did not retrieve a source for this in this session, it predates the V8 improvements cited above, and it should be treated as an outdated upper bound, not a current measurement.

### Gaps
- No current (2024–2026) source found giving parse/compile/execute milliseconds per 100 kB on a mid-range Android device. The V8 article gives ratios between devices, not per-kB cost, and is from 2019.
- web.dev articles on code splitting and modulepreload were not fetched (tool-call budget), so no web.dev-specific numbers are included.
- rollup-plugin-visualizer option names above are from memory, not from a fetched README.

---

## 6. Is moving from Vite 5 to newer Vite / Rolldown worthwhile for output size?

### Takeaway
Not for size. Vite 8 (released 12 March 2026, Rolldown + Oxc replacing Rollup + esbuild) is sold on build speed (10–30x) and the only output-size evidence found is one small anecdotal test showing about 2% smaller raw JS; the app's 2.14 MB entry chunk is an import-graph problem that the same fixes solve on Vite 5. Upgrade later for build speed and chunking controls, as a separate change.

### Cited Findings
- Vite 8 released March 12, 2026; replaces esbuild + Rollup with Rolldown, "a single, unified, Rust-based bundler", with Oxc as the compiler. Rolldown is "10-30x faster than Rollup" in benchmarks. The announcement gives no bundle-size figure. — [Vite blog: Announcing Vite 8](https://vite.dev/blog/announcing-vite8)
- Better tree-shaking via Oxc semantic analysis is described as a future optimisation, not a measured result; Rolldown enables "more flexible chunk splitting" and "module-level persistent caching". — [Vite blog: Announcing Vite 8](https://vite.dev/blog/announcing-vite8)
- Reported real-world results are all build time: Linear 46 s → 6 s; Ramp 57% reduction; Mercedes-Benz.io up to 38%; Beehiiv 64%. — [Vite blog: Announcing Vite 8](https://vite.dev/blog/announcing-vite8)
- Vite 8 requires Node.js 20.19+ or 22.12+; a compatibility layer auto-converts existing `esbuild` and `rollupOptions` config; for larger projects the recommended path is `rolldown-vite` on Vite 7 first, then Vite 8. No specific path from Vite 5 is described. — [Vite blog: Announcing Vite 8](https://vite.dev/blog/announcing-vite8)
- `@vitejs/plugin-react` v6 uses Oxc for React Refresh and drops Babel; v5 still works with Vite 8. The post does not mention the SWC plugin. — [Vite blog: Announcing Vite 8](https://vite.dev/blog/announcing-vite8)
- In Vite 8 `build.rollupOptions` is a deprecated alias of `build.rolldownOptions`; default minifier is Oxc ("only 0.5 ~ 2% worse compression" than terser, vs esbuild's "1 ~ 2%" in Vite 5 docs); default target is Baseline Widely Available (Chrome 111 / Safari 16.4) instead of Vite 5's Chrome 87 / Safari 14. — [Vite docs: build options](https://vite.dev/config/build-options); [Vite 5 docs: build options](https://v5.vite.dev/config/build-options)
- Single anecdotal size data point: a freshly scaffolded 24-component React dashboard using recharts and lucide-react produced 602,411 B of JS on Vite 7.3.5 and 588,318 B on Vite 8.0.16 (about 2.3% smaller, raw bytes, no gzip figure); build 2230 ms → 167 ms. The author cautions it is a local test, not a production migration. — [dev.to: Vite 8's Rolldown makes builds 13x faster](https://dev.to/curioustore_48788631d0e2e/vite-8s-rolldown-makes-builds-13x-faster-not-the-dev-server-2l3a)
- Rolldown's manual splitting is `codeSplitting.groups` (each with `test` regex and `name`, plus `minSize`/`maxSize`, where "`maxSize` acts as a target rather than a strict limit"). By default "Rolldown will try to capture its dependencies recursively without considering constraints"; `includeDependenciesRecursively: false` avoids that but "increases the chance of generating invalid output code"; groups can create circular imports, handled by a generated `runtime.js` chunk; `strictExecutionOrder: true` is the suggested fix for ordering problems. — [Rolldown docs: manual code splitting](https://rolldown.rs/in-depth/manual-code-splitting)
- The Register reported Rolldown's minification was still alpha at the March 2026 release. — [The Register: Vite 8 / Rolldown](https://theregister.com/2026/03/16/vite_8_rolldown) (via search summary)

### Inferences
- Size-relevant differences an upgrade would bring are indirect: (1) the newer default target drops 2020-era down-levelling (obtainable today on Vite 5 by setting `build.target`); (2) Oxc minifier marginally tighter than esbuild per the docs' ranges (overlapping ranges, so possibly nil); (3) regex-based `codeSplitting.groups` with size bounds is a more controllable replacement for manualChunks, but it has the same "captures dependencies recursively" trap described in section 2. None of these changes what is in the entry chunk's import graph.
- Risk side for this app: Vite 5 → 8 crosses three majors (6, 7, 8), changes the default browser target (a behaviour change for old Safari/Chrome unless `build.target` is pinned), swaps the minifier and bundler under libraries with unusual packaging (pdfjs-dist worker, onnxruntime-web/transformers wasm, quickjs-emscripten, spark), and the SWC React plugin's Vite 8 status was not confirmed. That is a poor fit for a "no behaviour change" size project; do it as its own task with a visual/regression pass, after the splitting work has a measured baseline.
- If build speed or the cleaner chunk controls are wanted later, the staged route from the announcement (rolldown-vite on Vite 7, then 8) implies first going 5 → 7 on Rollup, which is itself low-risk for output and is a reasonable intermediate stop.

### Gaps
- No official or rigorous comparison of output size (min or gzip) between Vite 5/Rollup+esbuild and Vite 8/Rolldown+Oxc on a large real app was found. The one data point is a toy app, single run, raw bytes.
- Whether Rolldown's minifier has left alpha by December 2026, and current Vite 8.x status of `@vitejs/plugin-react-swc`, were not verified.
- Rolldown "lazy barrel optimization" and `advancedChunks` naming were not found on the pages fetched; the current option name per the Rolldown docs page is `codeSplitting`.
- Vite 6 and 7 release notes were not reviewed for size-relevant changes.
