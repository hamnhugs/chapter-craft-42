# Network delivery, caching, fonts and critical-path loading for a static Vite React SPA on Vercel

Research date: 2026-12-09. Vercel doc pages carry their own `last_updated` stamps, noted where relevant. Nothing here was measured against the live site; every "check with curl" item is an unverified assumption until someone runs it.

## 1. Vercel Cache-Control defaults, recommended `headers` config, and the catch-all rewrite

### Takeaway
Vercel's documented default is `cache-control: public, max-age=0, must-revalidate`, and no Vercel page I found says a plain Vite build gets anything better for `/assets/`; the documented recommendation for content-hashed files is `max-age=31536000, immutable`, which has to be added in `vercel.json`. The catch-all rewrite does not shadow files that exist (filesystem wins), but a request for a chunk that no longer exists falls through to `index.html`, so the rewrite should exclude `/assets/` and the app should handle `vite:preloadError`.

### Cited Findings
- "The default value is `cache-control: public, max-age=0, must-revalidate` which instructs both the CDN and the browser not to cache." (page last updated 2026-09-14) — [Vercel: Cache-Control headers](https://vercel.com/docs/caching/cache-control-headers)
- Vercel's own recommended-settings table: "Immutable static assets (hashed JS, CSS, fonts) | `max-age=31536000, immutable` | Content-hashed assets. Frameworks like Next.js set this automatically." — [Vercel: Cache-Control headers](https://vercel.com/docs/caching/cache-control-headers)
- The paths Vercel itself serves as immutable are `/_next/static/immutable/` and `/_vercel/immutable/` ("Vercel serves them with `Cache-Control: public, max-age=31536000, immutable`"). Vite's `/assets/` is not named. — [Vercel: CDN Cache](https://vercel.com/docs/caching/cdn-cache)
- CDN side needs no configuration: "Static files are automatically cached on Vercel's global network for the lifetime of the deployment after the first request", and "If a static file is unchanged, the cached value can persist across deployments due to the hash used in the filename." Also "Vercel doesn't allow bypassing the cache for static files by design." — [Vercel: CDN Cache](https://vercel.com/docs/caching/cdn-cache)
- The Vite-on-Vercel page (last updated 2026-11-14) documents only the SPA rewrite `{"source": "/(.*)", "destination": "/index.html"}` and says nothing about asset cache headers. — [Vercel: Vite on Vercel](https://vercel.com/docs/frameworks/frontend/vite)
- July 17, 2026 changelog: Vercel reuses content-addressed static files across deployments, zero-config, for "supported frameworks"; Next.js 16.3 preview and later are named, "more frameworks, including Nitro" are coming. Vite SPA output is not mentioned. Reported figures (for Next.js-style query-parameter Skew Protection): 17% fewer CDN requests, 24% fewer bytes transferred, deployments up to 30% faster, global TTFB down up to 60% for frequently deployed projects. — [Vercel changelog](https://vercel.com/changelog/optimized-cdn-caching-and-deploying-of-immutable-static-assets)
- `vercel.json` docs give this static-asset example value in the `headers` form: `"key": "Cache-Control", "value": "public, max-age=31556952, immutable"`. — [Vercel: vercel.json](https://vercel.com/docs/project-configuration/vercel-json)
- A third-party deployment guide for Vite on Vercel uses three rules: `/assets/(.*)` → `max-age=31536000, immutable`; `/(.*).html` → `public, max-age=0, must-revalidate`; `/sw.js` → `public, max-age=0, must-revalidate`. — [Vite PWA: Vercel deployment](https://vite-pwa-org.netlify.app/deployment/vercel)
- Rewrites do not override real files: "The `source` property should NOT be a file because precedence is given to the filesystem prior to rewrites being applied." The legacy `routes` notes add that `rewrites` "checks the filesystem by default". — [Vercel: vercel.json](https://vercel.com/docs/project-configuration/vercel-json)
- Negative lookahead is supported in `rewrites` sources. Documented examples: `{ "source": "/((?!maintenance).*)", "destination": "/maintenance" }` and `"source": "/:path((?!uk/).*)"`. — [Vercel: vercel.json](https://vercel.com/docs/project-configuration/vercel-json)
- Vite on stale chunks: "When a new deployment occurs, the hosting service may delete the assets from previous deployments." Vite "emits `vite:preloadError` event when it fails to load dynamic imports", with the example `window.addEventListener('vite:preloadError', (event) => { window.location.reload() })`, and: "make sure to set `Cache-Control: no-cache` on the HTML file, otherwise the old assets will be still referenced." — [Vite: Building for Production](https://vite.dev/guide/build)
- Practitioner write-up (search summary, not fetched in full): an SPA fallback answers an unknown chunk path with `index.html`, the browser rejects it as a module because of the `text/html` MIME type; advice is to return a real 404 under `/assets/`, and to guard the `vite:preloadError` reload with a sessionStorage flag to avoid an infinite reload loop. Retrying the import cannot fix version skew because the old file is gone. — [OpenReplay blog](https://blog.openreplay.com/fix-failed-fetch-dynamic-import/)
- Skew Protection (Pro and Enterprise only) keeps old deployments' assets reachable, but zero-config support covers Next.js, SvelteKit, Qwik, Astro, Nuxt and React Router as a framework. "Other frameworks can implement Skew Protection by checking if `VERCEL_SKEW_PROTECTION_ENABLED` has value `1`" and appending `?dpl=<VERCEL_DEPLOYMENT_ID>`, an `x-deployment-id` header, or a `__vdpl` cookie. Default maximum age is 12 hours on Pro. Full-page navigations always get the latest deployment. — [Vercel: Skew Protection](https://vercel.com/docs/skew-protection)
- CDN-cacheable status codes include `404`, and `x-vercel-cache` in the response shows cache state. — [Vercel: CDN Cache](https://vercel.com/docs/caching/cdn-cache)

### Inferences
- Candidate `vercel.json`, assembled from the documented pieces above (not tested on this project; verify on a preview deployment with `curl -I`):
  ```json
  {
    "$schema": "https://openapi.vercel.sh/vercel.json",
    "headers": [
      {
        "source": "/assets/(.*)",
        "headers": [
          { "key": "Cache-Control", "value": "public, max-age=31536000, immutable" }
        ]
      }
    ],
    "rewrites": [
      { "source": "/((?!assets/).*)", "destination": "/index.html" }
    ]
  }
  ```
  `index.html` then keeps the default `public, max-age=0, must-revalidate`, which already matches Vite's "no-cache on the HTML" advice (revalidate every time, 304 when unchanged).
- With the default header, every repeat visit revalidates each JS/CSS file (a conditional request and 304 per file). `immutable` removes those round trips entirely; this is the largest repeat-visit win available from config alone. Size of the win was not measured.
- Because the app uses HashRouter, the only path the server ever needs to answer with HTML is `/`. The rewrite matters only for mistyped paths, so narrowing it carries little risk, but it does change what a missing `/assets/*` URL returns (404 instead of 200 HTML), which is the intended fix.
- Excluding `/assets/` from the rewrite makes a missing chunk a real 404, which makes `import()` reject cleanly and fire `vite:preloadError`. A one-shot guarded reload is the standard recovery. Given this project's history of reload loops, the guard (sessionStorage flag or timestamp) is not optional.
- A cached immutable asset that was wrongly stored as HTML would be pinned for a year. Adding the rewrite exclusion in the same deploy as the immutable header avoids ever caching an HTML fallback under an `/assets/` URL.
- Hand-rolled Skew Protection for a static Vite app would need `?dpl=` on every asset URL (Vite `experimental.renderBuiltUrl` or similar). I found no Vercel doc describing this for a plain Vite SPA; treat it as possible but unsupported territory.

### Gaps
- No Vercel source states the actual response header for `/assets/*` in a Vite project today. The default-header statement sits on a page framed around Function responses. Run `curl -sI https://<site>/assets/<file>.js` to confirm before and after.
- Not confirmed whether the July 2026 immutable-assets optimisation covers the Vite framework preset by December 2026.
- Not confirmed whether Vercel deletes or keeps old deployments' `/assets/` files reachable at the production domain after a new deploy without Skew Protection (Vite's docs only say hosts "may delete" them).
- Not confirmed whether Vercel's CDN caches the 404 for a missing asset and for how long.

## 2. Compression on Vercel

### Takeaway
Vercel's CDN compresses automatically with Brotli (preferred) or gzip based on `Accept-Encoding`; nothing is needed from the build. The docs do not mention zstd.

### Cited Findings
- "Vercel helps reduce data transfer and improve performance by supporting both Gzip and Brotli compression." Brotli "takes precedence over gzip" when the client supports it. (page last updated 2026-03-05) — [Vercel: CDN Compression](https://vercel.com/docs/how-vercel-cdn-works/compression)
- Vercel's stated Brotli gains over gzip: JavaScript 14% smaller, HTML 21% smaller, CSS 17% smaller. — [Vercel: CDN Compression](https://vercel.com/docs/how-vercel-cdn-works/compression)
- Compression is applied only to an allowlist of MIME types, including `text/html`, `text/css`, `text/javascript`, `application/javascript`, `application/json`, `image/svg+xml`, `application/wasm`, and font types `otf` and `ttf`. WOFF2 is not on the list. — [Vercel: CDN Compression](https://vercel.com/docs/how-vercel-cdn-works/compression)
- Verify with the `Content-Encoding` response header (`gzip` or `br`). `curl` does not send `Accept-Encoding` by default. — [Vercel: CDN Compression](https://vercel.com/docs/how-vercel-cdn-works/compression)
- WOFF2 already uses Brotli internally and compresses about 30% better than WOFF. — [web.dev: Best practices for fonts](https://web.dev/articles/font-best-practices)
- The CDN includes `Accept` and `Accept-Encoding` in the cache key by default. — [Vercel: CDN Cache](https://vercel.com/docs/caching/cdn-cache)

### Inferences
- Build-time precompression plugins (`vite-plugin-compression` and similar) add nothing on Vercel: the platform has no documented mechanism to serve a prebuilt `.br` file and compresses on its own.
- The app's 53 kB gzip CSS figure is probably closer to 44 kB on the wire with Brotli (53 × 0.83, using Vercel's 17% figure). This is arithmetic on Vercel's average, not a measurement.
- WOFF2 absent from the allowlist is correct behaviour, not a missed optimisation.

### Gaps
- zstd: a search of Vercel's docs found no mention; the compression page lists gzip and Brotli only. I could not confirm or rule out zstd support as of December 2026.
- Vercel does not document its Brotli quality level for static files.

## 3. Google Fonts performance

### Takeaway
The font loading chain is the most improvable part of the current critical path: CSS `@import` of Google Fonts creates a render-blocking chain across two extra origins. web.dev says to use `<link>` rather than `@import`, preconnect to both font origins, inline `@font-face` declarations, and self-host when you have a CDN with HTTP/2 (Vercel qualifies). The shared-cache argument for Google's CDN ended with cache partitioning in 2020.

### Cited Findings
- Preconnect needs both origins, with `crossorigin` on the file origin:
  ```html
  <link rel="preconnect" href="https://fonts.googleapis.com">
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
  ```
  — [web.dev: Best practices for fonts](https://web.dev/articles/font-best-practices)
- Avoid `@import` for Google Fonts; use `<link>` tags placed as early in the document as possible. — [web.dev: Best practices for fonts](https://web.dev/articles/font-best-practices)
- Inline `@font-face` rules in a `<style>` block in `<head>` so the browser finds them sooner; do not inline the font files themselves. — [web.dev: Best practices for fonts](https://web.dev/articles/font-best-practices)
- Self-hosting is recommended only with a CDN and HTTP/2; without them it is less likely to beat third-party fonts. Test transfer time including connection setup. — [web.dev: Best practices for fonts](https://web.dev/articles/font-best-practices)
- Fonts and background images referenced from CSS "aren't discovered until the browser downloads and parses those CSS files." — [web.dev: Preload critical assets](https://web.dev/articles/preload-critical-assets)
- Font preloads must carry `crossorigin` even same-origin: `<link rel="preload" href="font.woff2" as="font" type="font/woff2" crossorigin>`. "Fonts preloaded without the `crossorigin` attribute will be fetched twice!" — [web.dev: Preload critical assets](https://web.dev/articles/preload-critical-assets)
- Preload ignores `unicode-range`, so preload only the single most important file; overuse is counterproductive ("If too many resources are prioritized, effectively none of them are"). Chrome warns in the console about preloads unused about 3 seconds after `load`. — [web.dev: Best practices for fonts](https://web.dev/articles/font-best-practices); [web.dev: Preload critical assets](https://web.dev/articles/preload-critical-assets)
- `font-display` periods: `block` 2–3 s block, infinite swap; `swap` 0 ms block, infinite swap; `fallback` 100 ms block, 3 s swap; `optional` 100 ms block, no swap. Without it, Chromium and Firefox hide text up to 3 s and Safari indefinitely. Guidance: `optional` for best performance, `swap` to show text immediately; `swap` for branding and `optional` for body is a valid mix. — [web.dev: Best practices for fonts](https://web.dev/articles/font-best-practices)
- Preload interacts with CLS: preload with `font-display: block` or `fallback`, or use `optional` without preload. — [web.dev: Preload critical assets](https://web.dev/articles/preload-critical-assets)
- Subset with `unicode-range`; Latin fonts have roughly 100–1,000 glyphs. Check licences before subsetting or self-hosting. — [web.dev: Best practices for fonts](https://web.dev/articles/font-best-practices)
- Variable fonts replace several files but each is usually larger, so they pay off mainly when many weights and styles are used. Fewer web fonts is the first-order saving. — [web.dev: Best practices for fonts](https://web.dev/articles/font-best-practices)
- `size-adjust` on a fallback face reduces layout shift when the web font swaps in. — [web.dev: Best practices for fonts](https://web.dev/articles/font-best-practices)
- Cache partitioning: since Chrome 86 (October 2020) cross-site resources such as fonts are no longer shared between sites from the same CDN. (2020 opinion post, read via search summary.) — [Simon Wicki: Time to Say Goodbye to Google Fonts](https://wicki.io/posts/2020-11-goodbye-google-fonts/)
- Vite inlines CSS `@import` at build via `postcss-import`. — [Vite: Features](https://vite.dev/guide/features)

### Inferences
- Current chain for a first paint with web fonts: HTML → app CSS (render-blocking, 282 kB) → `@import` to fonts.googleapis.com (new DNS + TCP + TLS, discovered only after app CSS is parsed) → font files on fonts.gstatic.com (second new connection). Vite's `postcss-import` cannot inline a remote URL, so a remote `@import` survives into the built CSS and stays sequential. This should be confirmed by reading the built CSS and a network waterfall.
- Behaviour-preserving options, cheapest first:
  1. Add the two preconnects above to `index.html`. Zero risk; only saves connection setup.
  2. Move the Google Fonts stylesheet from CSS `@import` to `<link rel="stylesheet">` in `index.html` so it is discovered by the preload scanner in parallel with the app CSS. Requires `style-src` to allow `https://fonts.googleapis.com` and `font-src` to allow `https://fonts.gstatic.com` in the meta CSP (presumably already allowed, since fonts load today).
  3. Self-host as WOFF2 under `/assets/` (for example via Fontsource packages imported from JS/CSS, which Vite will hash). That removes both third-party connections, puts fonts under the `immutable` rule from section 1, allows a same-origin `preload` for the default theme's primary face, and allows tightening the CSP by dropping the Google origins.
  4. Load only the active theme's faces. `@font-face` rules alone do not trigger downloads; a face is fetched only when text on the page actually uses it. So six themes' worth of `@font-face` declarations cost CSS bytes but not font downloads, provided the request to Google is a single combined stylesheet. If each theme currently pulls its own stylesheet request, splitting font CSS per theme (dynamic `import()` of the theme's font CSS when the theme activates) saves requests. The stored-theme case needs care so the correct face is requested on first paint without a flash; that is the behaviour constraint.
- `display=swap` in the Google Fonts URL (or `font-display: swap` when self-hosting) keeps text visible during load. Whether the current URLs already carry `display=swap` needs checking in the source.

### Gaps
- No measured 2025–2026 benchmark comparing self-hosted and Google-CDN fonts was found; the sources are guidance plus a 2020 opinion post.
- No authoritative source was fetched on Fontsource or on Vite font plugins specifically (sizes, variable-font packages, subset handling). The recommendation to use Fontsource rests on general practice, not a cited source.
- The statement that browsers download a font only when a matching glyph is rendered is standard behaviour but was not cited from a source in this research.
- I did not inspect which families and weights the six themes load, so no byte estimate for fonts is given.

## 4. Resource hints for an SPA: preconnect, modulepreload, fetchpriority, Early Hints, Speculation Rules

### Takeaway
Vite already emits `modulepreload` for entry chunks and parallelises async-chunk dependencies, so the remaining manual hints are preconnects (Supabase is done, fonts are not) and possibly `Link` headers. Early Hints only helps when the server has think-time, which a CDN-cached static `index.html` does not, and Speculation Rules targets document navigations, so neither is relevant to a hash-routed SPA.

### Cited Findings
- "Vite automatically generates `<link rel="modulepreload">` directives for entry chunks" and "automatically rewrites code-split dynamic import calls with a preload step" so common chunks load in parallel with the async chunk. — [Vite: Features](https://vite.dev/guide/features)
- Preloaded scripts are fetched but not executed; preload "works best if you split your JavaScript bundles and only preload critical chunks." Shopify, Financial Times and Treebo "saw 1-second improvements" in metrics such as TTI and FCP from preloading. — [web.dev: Preload critical assets](https://web.dev/articles/preload-critical-assets)
- Preload is "mandatory for the browser", unlike preconnect and prefetch, so use sparingly. — [web.dev: Preload critical assets](https://web.dev/articles/preload-critical-assets)
- Fetch Priority: `fetch()` defaults to High priority; async/defer scripts default to Low; early `<head>` CSS is Highest and render-blocking; fonts are high. Background data can be demoted with `fetch(url, {priority: 'low'})`. Preload changes discovery, `fetchpriority` changes priority. Support: Chrome 102, Edge 102, Safari 17.2, Firefox 132. — [web.dev: Optimize resource loading with the Fetch Priority API](https://web.dev/articles/fetch-priority)
- Measured: Google Flights LCP improved from 2.6 s to 1.9 s with a high-priority hero image; an Oodle carousel experiment cut page load time by 2 seconds by lowering off-screen image priority. Both are image cases. — [web.dev: Fetch Priority](https://web.dev/articles/fetch-priority)
- Early Hints (103): supports only `preconnect` and `preload`; navigation requests only; HTTP/2 or HTTP/3. Chrome/Edge 103; Firefox preconnect from 120, preload from 123; Safari 17 preconnect only. Shopify and Cloudflare saw LCP gains of several hundred milliseconds, up to a second in one WebPageTest comparison. — [Chrome for Developers: Early Hints](https://developer.chrome.com/docs/web-platform/early-hints)
- "Early Hints are not useful if your server can send a 200 (or other final responses) right away." In that case use `preload`/`preconnect` in a `Link` header on the main response. — [Chrome for Developers: Early Hints](https://developer.chrome.com/docs/web-platform/early-hints)
- Speculation Rules "targets document URLs rather than specific resource files, and so makes sense for multi-page applications (MPAs) rather than single-page applications (SPAs)." It does not handle subresource prefetches. Limited availability (not Baseline). Inline rules need `'inline-speculation-rules'`, a hash, or a nonce in `script-src`. — [MDN: Speculation Rules API](https://developer.mozilla.org/en-US/docs/Web/API/Speculation_Rules_API)
- `vercel.json` `headers` can attach arbitrary response headers to a path. — [Vercel: vercel.json](https://vercel.com/docs/project-configuration/vercel-json)

### Inferences
- The remaining preconnect candidates are whatever third-party origins the boot path touches before first meaningful paint: the Supabase origin (already present; it needs `crossorigin` if the first request is a CORS `fetch`, which a Supabase call is), and the font origins if fonts stay on Google.
- A `Link: <https://xyz.supabase.co>; rel=preconnect; crossorigin` response header on `/` via `vercel.json` would let the browser start the connection before parsing HTML. With a small HTML file the gain over the in-HTML `<link>` is at most a few milliseconds; low priority.
- `fetchpriority` has little to offer here: the entry module, the stylesheet and `fetch()` calls are already high priority. The useful application is the reverse: marking non-critical boot-time fetches `priority: 'low'` so auth and first-screen data win contention.
- If route components are lazy-loaded, the chunk for the route the user lands on is discovered only after the entry chunk executes. Options that preserve behaviour: keep the landing route in the entry chunk, or inject `<link rel="modulepreload">` for it. With HashRouter the server cannot know the route, so only a default landing route can be preloaded statically.
- Speculation Rules: no use for `#/` navigation, which never leaves the document.

### Gaps
- Vercel Early Hints: searches of Vercel's docs returned nothing on 103 responses. I could not confirm whether Vercel's CDN emits 103 for static HTML as of December 2026; even if it did, the Chrome guidance above says it would not help a response that is ready immediately.
- No source measured `modulepreload` impact on a Vite SPA specifically.
- Whether the existing Supabase preconnect has the `crossorigin` attribute was not checked.

## 5. Pre-JS shell: critical CSS, inline skeleton, early auth/data, and CSP constraints

### Takeaway
The gap between HTML arrival and first useful paint can be closed without changing behaviour by (a) putting a styled static shell and a small inline `<style>` in `index.html` and (b) starting the auth/session work at module scope rather than inside React effects. The strict CSP matters: an inline `<script>` needs its exact sha256 hash in `script-src`, so prefer doing early work in the entry module, which `'self'` already allows.

### Cited Findings
- Critical CSS: web.dev's codelab went from FCP about 3 s (Lighthouse score 84) to FCP 0.9 s (score 100) after inlining critical CSS, a single lab test on a demo app. — [web.dev: Extract and inline critical CSS codelab](https://web.dev/articles/codelab-extract-and-inline-critical-css.md.txt)
- Keep above-the-fold content under 14 kB compressed to fit the first round trip; inlining too much CSS "delays the transmission of the rest of the HTML document." — [web.dev: Extract critical CSS](https://web.dev/articles/extract-critical-css)
- The 14 kB guideline is "based on fitting everything in the first network TCP roundtrip." — [SpeedCurve: Using critical CSS](https://www.speedcurve.com/web-performance-guide/using-critical-css-for-faster-rendering/)
- With the critical-CSS pattern the remaining CSS is usually lazy-loaded with JavaScript, and "it's a good idea to use `<link rel="preload">` to initiate the download sooner." — [web.dev: Preload critical assets](https://web.dev/articles/preload-critical-assets)
- CSP: `'self'` in `script-src` covers same-origin script files only. Inline scripts need a hash, a nonce, or `'unsafe-inline'`. For hashes, "the hash is computed without the script tags, and capitalization and whitespace matter, including leading or trailing whitespace." Hashes do not cover inline event handlers. — [MDN: CSP script-src](https://developer.mozilla.org/docs/Web/HTTP/Headers/Content-Security-Policy/script-src)
- CSP hashes for build-generated inline scripts can change between tool versions and must be regenerated. — [@vitejs/plugin-legacy CSP notes (mirror)](https://tessl.io/registry/tessl/npm-vitejs--plugin-legacy/files/docs/csp.md)
- `fetch()` runs at High priority by default. — [web.dev: Fetch Priority](https://web.dev/articles/fetch-priority)
- An in-progress `fetch()` at the moment of navigating away can block bfcache. — [web.dev: Back/forward cache](https://web.dev/articles/bfcache)

### Inferences
- Static shell: replace the plain "Loading…" text inside `#root` with static markup that matches the real app chrome (background colour, header bar, the same loading state). React's `createRoot().render()` replaces the contents of `#root`, so nothing changes functionally. Style it with a small inline `<style>` block. The meta CSP must permit inline styles (`style-src 'unsafe-inline'` or a hash of the block); check the current policy, since Tailwind/React apps commonly already allow inline styles.
- Theme flash: with six themes, the shell must paint in the stored theme's colours or it will flash. Reading the stored theme before first paint needs synchronous script. Under `script-src 'self'` the choices are an inline script with its sha256 added to the meta CSP, or a tiny external same-origin classic script in `<head>` (render-blocking, one extra request, but cacheable and CSP-clean). An inline script must be byte-stable through the Vite build for its hash to hold; verify the hash against the built `dist/index.html`, not the source.
- A CSP delivered by `<meta>` applies only to content parsed after it, so the meta tag must stay first in `<head>`, before any inline script or style. (General knowledge; not cited from a fetched source.)
- Early auth/data: `<script type="module">` is deferred by default, so the earliest CSP-clean place to start network work is the top of the entry module, before `createRoot`. Creating the Supabase client and calling `getSession()` at module scope, and passing the resulting promise into the app, starts auth while React is still initialising. Supabase reads the session from localStorage and only hits the network when a refresh is needed, so the saving is mostly on token-refresh loads and on whatever first data query depends on the session. First-screen queries that depend only on the user id can be chained off the same promise.
- An inline `<script>` in HTML that fires a `fetch` before the bundle loads would start earlier still (it does not wait for the bundle download), but it needs the Supabase URL, anon key and access token handling duplicated outside the client library, plus a CSP hash. The risk to behaviour is high relative to the gain; not recommended under the "preserve behaviour exactly" constraint.
- Full critical-CSS extraction tools (Critters/Beasties, `critical`) were built for prerendered HTML. For an SPA whose `index.html` is an empty shell, "critical CSS" reduces to the hand-written shell styles; the tools have nothing to extract. Keeping the main stylesheet render-blocking while the shell is styled inline is acceptable, because an inline `<style>` earlier in `<head>` does not make the shell paint before a later blocking stylesheet finishes. To let the shell paint first, the main stylesheet must be non-blocking (for example injected by JS, or `media` swap), which Vite does not do by default and which risks unstyled flashes. This is the real trade-off and needs a waterfall measurement before committing.

### Gaps
- No source was found measuring an inline app shell on a client-rendered SPA specifically; the cited numbers are for critical CSS on content pages.
- No Supabase documentation was consulted on early `getSession()` behaviour; the description of localStorage reads is from general knowledge of supabase-js and should be confirmed against the installed version.
- No source was fetched on `<meta>` CSP ordering rules or on which directives meta CSP ignores.
- I did not read the project's current CSP string, so which of `style-src 'unsafe-inline'`, hashes, or font origins it already contains is unknown.

## 6. Tailwind 3 CSS size (282 kB / 53 kB gzip)

### Takeaway
282 kB is far outside what Tailwind says to expect ("less than 10kB, even for large projects"), which points to something other than utilities in use: a safelist, an over-broad `content` glob, or a large amount of hand-written and per-theme CSS. Vite already minifies CSS and splits CSS for async chunks, so the lever is finding what the bytes are, not adding a minifier.

### Cited Findings
- Tailwind v3: "this usually leads to CSS files that are less than 10kB, even for large projects", and Netflix Top 10 "delivers only 6.5kB of CSS over the network." — [Tailwind CSS v3: Optimizing for Production](https://v3.tailwindcss.com/docs/optimizing-for-production)
- Tailwind v3 recommends minifying with cssnano and compressing with Brotli; PostCSS snippet: `...(process.env.NODE_ENV === 'production' ? { cssnano: {} } : {})`. — [Tailwind CSS v3: Optimizing for Production](https://v3.tailwindcss.com/docs/optimizing-for-production)
- "Vite uses Lightning CSS to minify CSS in production builds by default." There is also "experimental support for using Lightning CSS for CSS processing entirely" via `css.transformer: 'lightningcss'`. — [Vite: Features](https://vite.dev/guide/features)
- "Vite automatically extracts the CSS used by modules in an async chunk and generates a separate file for it." Disable with `build.cssCodeSplit: false`. — [Vite: Features](https://vite.dev/guide/features)
- Early `<head>` CSS is fetched at Highest priority and is render-blocking. — [web.dev: Fetch Priority](https://web.dev/articles/fetch-priority)
- Vercel serves CSS with Brotli, on average 17% smaller than gzip. — [Vercel: CDN Compression](https://vercel.com/docs/how-vercel-cdn-works/compression)
- Secondary sources link oversized Tailwind output to dynamic class construction and accumulated safelist entries. (Blog-level, read via search summary.) — [Tailwind performance guide (camoa)](https://camoa.github.io/dev-guides/design-systems/tailwind/performance-optimization)

### Inferences
- The Vite docs quote about Lightning CSS being the default minifier describes current Vite. Older Vite majors used esbuild for CSS minification. Either way CSS is already minified, so adding cssnano on top will yield little. Check the project's Vite version before touching `build.cssMinify`.
- Likely contributors in this project, to be confirmed by inspecting the built file: six themes each with their own custom CSS (header art, rooms, worm effects, keyframes), which Tailwind cannot tree-shake because hand-written CSS in the global stylesheet is always emitted; any `safelist` patterns in `tailwind.config`; a `content` glob that scans files it should not; many arbitrary-value classes; inlined `data:` URIs or SVG in CSS.
- A quick diagnosis that changes nothing: split the built CSS by origin (count bytes in `@keyframes`, per-theme selector prefixes, `data:` URIs, and Tailwind utility rules).
- Code-splitting path that preserves behaviour: CSS imported from a lazily loaded component (`React.lazy`) is emitted as a separate file by Vite and loaded with that chunk. Moving per-theme and per-feature hand-written CSS out of the global stylesheet into the components that own them (theme rooms, worm effects, labs) shrinks the render-blocking file without changing output. Tailwind utilities themselves stay in the main file because Tailwind 3 generates one stylesheet from the `@tailwind` directives.
- Caveat for theme CSS split by dynamic import: a theme's CSS must be loaded before that theme paints, or there is a flash. The stored theme at boot is the case to handle (load its CSS as part of the entry path).
- Does 53 kB gzip measurably delay FCP? On a first visit the stylesheet is on the critical path and at roughly 44–53 kB compressed it needs several round trips beyond the initial congestion window (the 14 kB guideline above), so on slow mobile connections it plausibly costs a few hundred milliseconds; on broadband it is small relative to JS boot. On repeat visits with `immutable` it costs nothing. This is reasoning from the cited guidelines, not a measurement.

### Gaps
- No source gives a measured FCP delta for a stylesheet of this specific size; a throttled WebPageTest/Lighthouse run before and after is needed.
- I did not open the project's `tailwind.config`, `postcss.config`, or built CSS, so the actual cause of the 282 kB is undiagnosed.
- The Vite features page did not confirm the `build.cssMinify` option name or its default per Vite version.

## 7. Service worker / Workbox precache: worth reintroducing?

### Takeaway
No. The documented failure modes (stale HTML pointing at deleted chunks, mixed versions after `skipWaiting`, reload loops) are the same class of problem this project already hit, and immutable HTTP caching plus bfcache delivers most of the repeat-visit benefit with none of that risk. A service worker is justified only if offline use becomes a requirement.

### Cited Findings
- `vite-plugin-pwa` auto-update mode "will force `workbox.clientsClaim` and `workbox.skipWaiting` to true." — [Vite PWA: Auto update](https://vite-pwa-org.netlify.app/guide/auto-update)
- Practitioner guidance (search summary): "A long-cached index.html plus content-hashed chunks is the classic post-deploy break"; a new worker "sits in waiting until every client controlled by the old worker closes; a refresh does not release it"; `skipWaiting()` lets the new worker control pages loaded by the old version, so for apps where mixed versions break, prompt the user and reload on `controllerchange`. — [pwa-offline-cache-contracts](https://www.skills.sh/voidmatcha/frontend-niche-skills/pwa-offline-cache-contracts)
- A Vue PWA cache-busting write-up reports getting "stuck in a reload loop" from activation timing ("it calls updated and then tries to activate but then reloads"). — [Medium / JS Dojo: VueJS PWA cache busting](https://medium.com/js-dojo/vuejs-pwa-cache-busting-8d09edd22a31)
- Long-standing WebKit bug report: installed PWAs on iOS using old assets after a new service worker and assets were published. — [WebKit bug 199110](https://bugs.webkit.org/show_bug.cgi?id=199110)
- In workbox-build / vite-plugin-pwa, setting `globPatterns` overrides the defaults instead of extending them, which can silently drop assets. — [pwa-offline-cache-contracts](https://www.skills.sh/voidmatcha/frontend-niche-skills/pwa-offline-cache-contracts)
- The Vite PWA Vercel guide still requires `public, max-age=0, must-revalidate` on `/sw.js` and HTML and `max-age=31536000, immutable` on `/assets/`, so the HTTP cache rules are needed either way. — [Vite PWA: Vercel deployment](https://vite-pwa-org.netlify.app/deployment/vercel)
- bfcache restores are instant and back/forward navigations are about 1 in 10 on desktop and 1 in 5 on mobile. — [web.dev: Back/forward cache](https://web.dev/articles/bfcache)

### Inferences
- With `immutable` on hashed assets, a repeat visit costs one conditional request for `index.html` (304) and zero requests for JS/CSS/fonts. A precaching service worker would remove only that one HTML round trip, in exchange for an update lifecycle that must be handled correctly forever.
- Keep the existing unregister-on-load code. Clients that still hold the old worker need it, and removing it would change behaviour for them.
- What HTTP caching cannot give: offline start, and instant start on a connection too poor to complete the HTML revalidation.

### Gaps
- No rigorous source quantifies the repeat-visit speed difference between a precaching service worker and immutable HTTP caching.
- The sources on service worker pitfalls are GitHub issues, blogs and a community skill page, not official Workbox or Chrome documentation; none was fetched in full.
- I did not review the project's unregister code or the history of the original reload loop.

## 8. bfcache: blockers, eligibility checks, `no-store`, WebSockets

### Takeaway
For this app the realistic bfcache blockers are open IndexedDB connections, in-flight fetches and (outside Chrome and Safari) the Supabase realtime WebSocket; the default Vercel HTML header (`max-age=0, must-revalidate`) is fine, and `no-store` should not be added to `index.html`. Check eligibility in DevTools → Application → Back/forward cache.

### Cited Findings
- (Article last updated October 16, 2026.) `Cache-Control: no-store` on the page resource has historically made pages ineligible; use `no-cache` or `max-age=0` for content that must stay fresh but is not sensitive. Chrome is working on changing how it handles `no-store` pages in a privacy-preserving way. — [web.dev: Back/forward cache](https://web.dev/articles/bfcache)
- Open WebSocket or WebRTC connections: some browsers block caching; per the article, Chrome (as of 149) and Safari do not block on open WebSockets, other browsers do. — [web.dev: Back/forward cache](https://web.dev/articles/bfcache)
- Open IndexedDB connections may prevent caching; in-progress `fetch()` or XHR can prevent caching. — [web.dev: Back/forward cache](https://web.dev/articles/bfcache)
- `unload` listeners make pages ineligible in Firefox desktop; use `pagehide`. Chrome has deprecated `unload`. `beforeunload` should be added only while there are unsaved changes. — [web.dev: Back/forward cache](https://web.dev/articles/bfcache)
- Pages opened with a non-null `window.opener` cannot be cached; use `rel="noopener"`. — [web.dev: Back/forward cache](https://web.dev/articles/bfcache)
- Recommended pattern: close connections on `pagehide` (or `freeze`) and reopen on `pageshow` (or `resume`); detect a restore with `event.persisted` in `pageshow` and refresh state. — [web.dev: Back/forward cache](https://web.dev/articles/bfcache)
- Testing: DevTools → Application → Back-forward Cache → "Run Test" (issues marked "Actionable"); Lighthouse 10+ has a bfcache audit and a `no-unload-listeners` audit; Chrome's `NotRestoredReasons` API reports reasons in the field. — [web.dev: Back/forward cache](https://web.dev/articles/bfcache)
- Vercel's default HTML header is `public, max-age=0, must-revalidate`, not `no-store`. — [Vercel: Cache-Control headers](https://vercel.com/docs/caching/cache-control-headers)

### Inferences
- bfcache matters for an SPA only when the user leaves the document and comes back (external link, OAuth redirect to the Supabase/Google sign-in page and back, back button from another site). In-app `#/` navigation never involves it. The value is therefore modest but real for auth redirects and outbound links.
- Supabase realtime keeps a WebSocket open. In Chrome and Safari that no longer blocks; in Firefox it may. Closing realtime channels on `pagehide` and resubscribing on `pageshow` would improve eligibility, but it alters connection lifecycle and could drop events in the gap, so under the "preserve behaviour exactly" constraint it is a change to weigh, not a free win.
- If the app (or Supabase auth storage, or any local book/audio cache) holds IndexedDB connections open, that is a candidate blocker worth checking in the DevTools test before anything else.
- A restored page skips boot entirely, so any "on load" logic (service worker unregister, session check, sky/time-of-day theme) does not re-run. A `pageshow` handler with `event.persisted` is the hook if any of that needs refreshing; today, with bfcache possibly already working in Chrome, this may be existing behaviour.

### Gaps
- Eligibility of the live app was not tested; the DevTools test would answer it in under a minute.
- No Supabase documentation was consulted on realtime behaviour across `pagehide`/`pageshow` or after a bfcache restore.
- The Chrome 149 WebSocket statement comes from a summary of the web.dev article; the exact wording and any conditions (for example the connection being closed on entry to bfcache) should be read in the original before relying on it.
