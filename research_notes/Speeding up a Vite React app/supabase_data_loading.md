# Supabase data loading and startup-request performance (React 18 SPA, supabase-js v2, TanStack Query v5)

Scope note: browser-direct Supabase, no SSR. All pages were fetched on 2026-12-09. Where a claim could not be confirmed from a page fetched in this session it is listed under Inferences or Gaps, not Cited Findings. Several widely repeated facts (marked "from memory, unverified") could not be re-confirmed because the relevant doc page did not return the text.

## 1. Supabase Auth startup: getSession vs getUser, onAuthStateChange / INITIAL_SESSION, pitfalls, safety with RLS

### Takeaway
`getSession()` reads the stored session and only touches the network when the access token is expired or about to expire; `getUser()` always makes a round trip to the Auth server. A browser SPA can render from the stored session immediately and let the server (RLS on the JWT) be the authority, so a blocking `getUser()` before first paint is pure added latency.

### Cited Findings
- `getSession` "loads values directly from the storage attached to the client" and "Returns the session, refreshing it if necessary." The session "can be null if the session is not detected". — [Supabase JS reference: getSession](https://supabase.com/docs/reference/javascript/auth-getsession)
- The warning against `getSession` is specific to cookie-based (server) storage: "the values in it may not be authentic and therefore it's strongly advised against using this method"; in that case "Use GoTrueClient.getUser instead." — [Supabase JS reference: getSession](https://supabase.com/docs/reference/javascript/auth-getsession)
- `getUser` "performs a network request to the Supabase Auth server", so "the returned value is authentic and can be used to base authorization rules on." — [Supabase JS reference: getUser](https://supabase.com/docs/reference/javascript/auth-getuser)
- In the client source, `_recoverAndRefresh` "Recovers the session from LocalStorage and refreshes the token"; the refresh call (`_callRefreshToken`) is only made when the session expires within the expiry margin and `autoRefreshToken` is on. `__loadSession` notes "A session is considered expired before the access token _actually_ expires." — [auth-js GoTrueClient.ts](https://raw.githubusercontent.com/supabase/auth-js/master/src/GoTrueClient.ts)
- `_initialize` "is automatically called when instantiating the client", i.e. session recovery starts at `createClient()`, not at first `getSession()` call. — [auth-js GoTrueClient.ts](https://raw.githubusercontent.com/supabase/auth-js/master/src/GoTrueClient.ts)
- `INITIAL_SESSION` is emitted through `onAuthStateChange` (with `null` on error); `_onVisibilityChanged` calls `_recoverAndRefresh` when the page becomes visible, which can emit `SIGNED_IN` again; `TOKEN_REFRESHED` is emitted after a new session is saved. — [auth-js GoTrueClient.ts](https://raw.githubusercontent.com/supabase/auth-js/master/src/GoTrueClient.ts)
- Access tokens default to 1 hour (recommended; under 5 minutes discouraged). Refresh tokens are single-use with a 10-second reuse interval. `autoRefreshToken` defaults to `true`; in browsers auto refresh pauses while the tab is hidden and resumes with a session check when it becomes visible. — [Supabase Auth: User sessions](https://supabase.com/docs/guides/auth/sessions)
- The `onAuthStateChange` reference page states the callback is "Safe to use without an async function as callback." — [Supabase JS reference: onAuthStateChange](https://supabase.com/docs/reference/javascript/auth-onauthstatechange)

### Inferences
- Startup cost: for a returning user whose 1-hour access token is still valid, `getSession()` / `INITIAL_SESSION` resolve with zero network requests. If the token has expired (typical for a visit more than an hour after the last one) exactly one refresh round trip to `/auth/v1/token` happens before the session resolves. `getUser()` adds a second, always-on round trip to `/auth/v1/user` on top.
- Rendering optimistically from the stored session is safe for a browser-direct app because the stored session only decides what the UI shows; every PostgREST / Storage / Functions request still carries the JWT and is authorised server-side by RLS. A tampered localStorage session cannot read data it has no valid JWT for. The docs' authenticity warning is about server code trusting cookie storage, which does not apply here.
- Pattern that preserves behaviour:
  ```ts
  // subscribe once, at module scope or in the top provider
  supabase.auth.onAuthStateChange((event, session) => {
    // synchronous state update only
    setSession(session); setAuthReady(true);
    // anything that calls supabase again must be deferred:
    if (event === 'SIGNED_IN' || event === 'INITIAL_SESSION') {
      setTimeout(() => { void loadUserData(session?.user.id); }, 0);
    }
  });
  ```
- Because `SIGNED_IN` re-fires on tab refocus, a data loader keyed on "SIGNED_IN happened" will refetch the entire library every time the user returns to the tab. Keying loads on `session.user.id` changing (not on the event) removes those repeat loads without changing behaviour.
- Even earlier render: the user id can be read synchronously from the `sb-<project-ref>-auth-token` localStorage entry to show the cached library before the auth client finishes initialising, then reconciled when `INITIAL_SESSION` arrives.

### Gaps
- The well-known warning that `await`-ing other Supabase calls inside an `onAuthStateChange` callback can deadlock (the callback runs while the auth lock is held), and the official `setTimeout(..., 0)` workaround, could NOT be re-quoted in this session: the reference page returned only the "Safe to use without an async function" line and the troubleshooting URL returned 404. Treat it as from memory, unverified; the writer should link the reference page's notes section after checking it.
- No source gives a measured millisecond cost for `getUser()`; it is one HTTPS round trip to the project region, so cost depends on user distance from the region.
- `getClaims()` (local JWT verification with asymmetric signing keys) was not documented on the pages fetched.

## 2. PostgREST query efficiency: columns, embedding, pagination, count, RPC batching, parallelism

### Takeaway
The big wins are trimming payloads (named columns, no large JSON/text in list queries), collapsing N+1 calls into embedded selects or one RPC, and avoiding `count: 'exact'` unless needed. Add an explicit `.eq('user_id', id)` even when RLS already restricts rows.

### Cited Findings
- Adding an explicit filter that duplicates the RLS policy lets Postgres build a better plan: benchmark 171 ms → 9 ms. — [Supabase RLS performance discussion #14576](https://github.com/orgs/supabase/discussions/14576); recommendation repeated in [RLS performance docs](https://supabase.com/docs/guides/database/postgres/row-level-security-performance)
- `Prefer: count=exact` returns the true total but "the larger the table the slower this query runs in the database"; `planned` uses Postgres statistics (fast, approximate, e.g. 3572000 vs true 3573458); `estimated` returns exact below `db-max-rows` and planned above it. — [PostgREST: Pagination and Count](https://docs.postgrest.org/en/v13/references/api/pagination_count.html)
- Pagination is by `limit`/`offset` query params or `Range` headers (`Range: 0-19` = first twenty rows); `Content-Range: 0-17/*` means the total was not requested. — [PostgREST: Pagination and Count](https://docs.postgrest.org/en/v13/references/api/pagination_count.html)
- supabase-js retries only GET/HEAD/OPTIONS on 503/520/network failure with exponential backoff; POST `.rpc()` calls are not retried unless called with `{ get: true }`; excessive retries can "exhaust the Data API connection pool"; a stalled request never retries, so `AbortSignal.timeout(...)` is needed to cap it. — [Supabase: Automatic retries in supabase-js](https://supabase.com/docs/guides/api/automatic-retries-in-supabase-js)
- Plan inspection from the client: `.explain({ analyze: true })` is available through the Data API (example shows an Index Scan with `Execution Time: 0.046 ms`). — [RLS performance docs](https://supabase.com/docs/guides/database/postgres/row-level-security-performance)

### Inferences
- `select('*')` on a books table that carries chapter text, extracted figures or JSON blobs downloads all of it for the library grid. Replacing it with the exact columns the grid renders is behaviour-preserving provided every consumer of that list state is checked for fields it reads; detail columns can be fetched when a book is opened.
- Embedding (`select('id,title,notes(id,title)')`) turns "list + one query per row" into a single request; a `security invoker` RPC returning one JSON object (`settings`, `entitlements`, `notebooks`, `books`) turns the whole startup fan-out into one round trip. Trade-off: one RPC is as slow as its slowest part, so data needed for first paint should not be bundled with slow data.
- A startup RPC declared `stable` and called with `{ get: true }` is a GET and therefore gets the built-in retry behaviour.
- For counts used only as badges, `head: true` with `count` avoids transferring rows; `exact` is cheap on small per-user tables with an indexed filter, expensive on large ones.

### Gaps
- No Supabase or PostgREST page fetched states whether the Data API is served over HTTP/2 or HTTP/3 or recommends a parallel-request ceiling. Browsers limit HTTP/1.1 to about 6 connections per origin and multiplex on HTTP/2; whether `<ref>.supabase.co` negotiates h2/h3 should be checked in DevTools (Protocol column). Unverified here.
- No official measured numbers for `select('*')` vs named columns; impact is proportional to bytes and JSON parse time and must be measured in the app.
- Docs for embedding syntax and RPC were not fetched in this session (standard, stable features).

## 3. Database side: RLS policy performance, indexes, finding slow queries

### Takeaway
Three policy edits carry most of the gain and change no behaviour: index the policy column, write `(select auth.uid())` instead of `auth.uid()`, and add `to authenticated`. Supabase's own benchmarks show two to four orders of magnitude on large tables.

### Cited Findings
Benchmarks from the Supabase RLS performance discussion (large test tables; times in ms) — [GitHub discussion #14576](https://github.com/orgs/supabase/discussions/14576):

| Change | Before | After |
|---|---|---|
| Index on `user_id` used by `auth.uid() = user_id` | 171 | < 0.1 |
| `auth.uid() = user_id` → `(select auth.uid()) = user_id` | 179 | 9 |
| `is_admin()` (table join) → `(select is_admin())` | 11,000 | 7 |
| `is_admin() OR auth.uid() = user_id` → both wrapped in select | 11,000 | 10 |
| `has_role() = role` → `(select has_role()) = role` | 178,000 | 12 |
| `team_id = any(user_teams())` → `team_id = any(array(select user_teams()))` | 173,000 | 16 |
| Add `.eq`/`where` on `user_id` alongside RLS | 171 | 9 |
| `auth.uid() in (join on col)` → `col in (join on auth.uid())` | 9,000 | 20 |
| No `TO` → `TO authenticated` (when anon is the caller) | 170 | < 0.1 |

- Wrapping the function call in `select` lets the optimiser run it once per statement as an `initPlan` instead of once per row; this only works when the result does not depend on row data. — [Supabase RLS docs](https://supabase.com/docs/guides/database/postgres/row-level-security)
- Example policy: `create policy "rls_test_select" on test_table to authenticated using ( (select auth.uid()) = user_id );` — [Supabase RLS docs](https://supabase.com/docs/guides/database/postgres/row-level-security)
- A column counts as indexed for this purpose only when it is the first column of a btree index: `create index userid on test_table using btree (user_id);` — [Supabase RLS docs](https://supabase.com/docs/guides/database/postgres/row-level-security)
- Baseline symptom to look for: sequential scan with `Rows Removed by Filter: 100000`, `Execution Time: 171.033 ms`. — [RLS performance docs](https://supabase.com/docs/guides/database/postgres/row-level-security-performance)
- Rewrite join policies so the row column is compared with a fixed set: `team_id in (select team_id from team_user where user_id = (select auth.uid()))`; lists over 1000 items may need another approach. Security definer functions are suggested to bypass RLS on a join table. — [RLS performance docs](https://supabase.com/docs/guides/database/postgres/row-level-security-performance)
- Method for measuring: run `explain analyze` with RLS on and off. — [RLS performance docs](https://supabase.com/docs/guides/database/postgres/row-level-security-performance)

### Inferences
- These benchmark tables are about 100k rows; a personal library app with small tables will see smaller absolute gains, but storage `objects` policies and chat-message tables grow fastest and benefit most.
- Policies that reach other tables (e.g. entitlements checked from a book policy) are the likeliest hidden cost; they are fixed by the `(select fn())` wrap, not by indexes.

### Gaps
- Pages for the Dashboard Query Performance report, the Performance/Security Advisors (lints `auth_rls_initplan`, `unindexed_foreign_keys`, `multiple_permissive_policies`) and `pg_stat_statements` were not fetched in this session; their existence is from memory, unverified. The writer should cite `supabase.com/docs/guides/database/inspect` and `.../database/database-advisors` after checking.

## 4. Request waterfalls in client apps: detecting and flattening

### Takeaway
Every sequential step costs at least one round trip; the fix is to start all independent requests at the same moment and as early as possible (ideally before React mounts), then let components read the in-flight promises.

### Cited Findings
- A request waterfall is when a request "does not start until _after_ another request for a resource has finished." Each step is at least one round trip unless cached locally. — [TanStack Query: Performance & Request Waterfalls](https://tanstack.com/query/v5/docs/framework/react/guides/request-waterfalls)
- Arithmetic: 4 round trips at 250 ms latency ("not uncommon on 3g networks") = 1000 ms of latency alone; flattening to 2 gives 500 ms. — [TanStack Query: Request Waterfalls](https://tanstack.com/query/v5/docs/framework/react/guides/request-waterfalls)
- A client-rendered app already has a double waterfall (Markup → JS → Query) before any data request can start. — [TanStack Query: Request Waterfalls](https://tanstack.com/query/v5/docs/framework/react/guides/request-waterfalls)
- Causes: serial queries in one component (dependent queries; multiple `useSuspenseQuery` calls run serially while plain `useQuery` calls run in parallel); nested components where the parent withholds the child until its own query finishes; code splitting (lazy component JS must load before its query starts; the Feed example becomes five round trips). — [TanStack Query: Request Waterfalls](https://tanstack.com/query/v5/docs/framework/react/guides/request-waterfalls)
- Fixes: restructure the API so dependent requests become one; hoist child queries to the parent; `useSuspenseQueries`; prefetch at parent or router level. Hoisting a lazy component's fetch into the parent lets it run alongside the JS download at the cost of putting fetch code in the main bundle. Check the Network tab periodically; not every waterfall needs removing. — [TanStack Query: Request Waterfalls](https://tanstack.com/query/v5/docs/framework/react/guides/request-waterfalls)
- Prefetch APIs: in the current v5 docs `queryClient.query(...)` is shown and `prefetchQuery` is described as deprecated, to be removed in the next major. `usePrefetchQuery` starts a fetch above a Suspense boundary; without Suspense, call `useQuery` in the parent with `notifyOnChangeProps: []`. Router loaders should `await` critical data and fire secondary data with `void queryClient.query(opts).catch(noop)`. A prefetched query with no observer is removed after `gcTime`. — [TanStack Query: Prefetching & Router Integration](https://tanstack.com/query/v5/docs/framework/react/guides/prefetching)
- `queryClient.setQueryData(['todos'], todos)` primes a query when data is already in hand. — [TanStack Query: Prefetching](https://tanstack.com/query/v5/docs/framework/react/guides/prefetching)

### Inferences
- This app's waterfall is: JS → auth resolve → provider A effects → provider B effects (often gated on A's state) → components' own effects → cover image URLs → images. Two nested Context providers with `useEffect` loaders are the "nested component" case: the inner provider's effect cannot run until the outer one renders children.
- Flattening without behaviour change: one `loadStartup(userId)` that issues all independent reads with `Promise.all` (or `Promise.allSettled` to keep per-section error handling identical), started from the auth callback or module scope; providers then consume its result. Requests that need only the user id (settings, notebooks, entitlements, books, chat list) are all independent.
- "Start before mount": since the user id is available synchronously from localStorage, the startup fetch can be kicked off in the entry module in parallel with React's first render and lazy chunk downloads.
- Check which `prefetchQuery` vs `query` API exists in the installed @tanstack/react-query version before using either name; `prefetchQuery` remains valid in v5 releases that predate the deprecation.

### Gaps
- No web.dev page on waterfalls was fetched; the TanStack guide is the only primary source here.

## 5. Caching for instant repeat visits

### Takeaway
Persisting the last-known library/settings locally and rendering it immediately while revalidating in the background removes the network from time-to-usable-screen on repeat visits. With React Query this is `PersistQueryClientProvider` plus a raised `gcTime`; without it, a hand-rolled cache-then-network read does the same.

### Cited Findings
- Defaults: cached data is considered stale immediately; inactive queries are "garbage collected after 5 minutes"; stale queries refetch on new mount, window refocus and network reconnect; failed queries are "silently retried 3 times, with exponential backoff delay"; results are "structurally shared to detect if data has actually changed", so unchanged data keeps its reference. — [TanStack Query: Important Defaults](https://tanstack.com/query/v5/docs/framework/react/guides/important-defaults)
- `persistQueryClient` options: `maxAge` default 24 hours, `buster` default `''`. `gcTime` must be at least `maxAge` or the restored cache is discarded early (client default is 5 minutes); `Infinity` disables GC. A mismatched `buster` (e.g. build hash) discards the stored cache. — [TanStack Query: persistQueryClient](https://tanstack.com/query/v5/docs/framework/react/plugins/persistQueryClient)
- `PersistQueryClientProvider` keeps queries idle until restore finishes; afterwards they refetch unless restored data is still fresh; `onSuccess` is where `resumePausedMutations` is called. `useIsRestoring` exposes restore state. — [TanStack Query: persistQueryClient](https://tanstack.com/query/v5/docs/framework/react/plugins/persistQueryClient)
- Storage persisters throttle writes to at most once per second. Web Storage is limited to about 5 MB; IndexedDB is faster, stores more and needs no serialisation. Official IndexedDB persister example uses `idb-keyval` `get/set/del` behind `persistClient/restoreClient/removeClient`. — [TanStack Query: persistQueryClient](https://tanstack.com/query/v5/docs/framework/react/plugins/persistQueryClient)
- Setup code:
  ```tsx
  const queryClient = new QueryClient({
    defaultOptions: { queries: { gcTime: 24 * 60 * 60 * 1000 } },
  })
  const persister = createAsyncStoragePersister({ storage: window.localStorage })
  <PersistQueryClientProvider client={queryClient} persistOptions={{ persister }}>
  ```
  — [TanStack Query: persistQueryClient](https://tanstack.com/query/v5/docs/framework/react/plugins/persistQueryClient)

### Inferences
- With a synchronous localStorage read, cached data can be in state on the very first render; an IndexedDB restore is async, so one frame of skeleton is still possible. For a small library list, a sync read of a compact per-user key gives the fastest paint; large data (chat history) belongs in IndexedDB.
- Hand-rolled equivalent inside the existing providers, no React Query needed:
  ```ts
  const KEY = `lib:v1:${userId}`;
  const cached = safeParse(localStorage.getItem(KEY));   // sync, before first paint
  const [books, setBooks] = useState(cached ?? []);
  const [loading, setLoading] = useState(!cached);
  useEffect(() => { fetchBooks(userId).then(rows => {
    setBooks(rows); setLoading(false);
    try { localStorage.setItem(KEY, JSON.stringify(rows)); } catch {}
  }); }, [userId]);
  ```
  Requirements to keep behaviour exact: key by user id, clear on sign-out, version the key (schema change = new key), wrap storage in try/catch, and never cache signed URLs past their expiry.
- Caveat on "behaviour unchanged": stale-while-revalidate briefly shows the previous visit's data (e.g. a book deleted on another device) until the refetch lands. Data is identical once revalidated; whether that brief window counts as a change is a product call. Entitlements should not be granted from cache alone if they unlock paid features, or at least must be reconciled immediately.
- Raising `staleTime` (e.g. 30–60 s) for rarely-changing data removes duplicate refetches caused by remounts and window focus; this changes refetch frequency, not results.
- Structural sharing means a background refetch returning identical data does not re-render consumers; a hand-rolled cache should do a cheap equality check before `setState` to get the same effect.

### Gaps
- The Important Defaults page as fetched gave no numeric `staleTime`; the value 0 is from memory, unverified.
- `placeholderData` / `keepPreviousData` and `initialData` + `initialDataUpdatedAt` pages were not fetched; their semantics (placeholder is not written to the cache, initialData is) are from memory, unverified.
- No measured numbers for restore time of localStorage vs IndexedDB persisters were found.

## 6. Supabase Storage delivery: CDN, cacheControl, Smart CDN, transforms, signed URLs, PDFs with pdf.js

### Takeaway
The most common avoidable cost is minting a fresh signed URL for every cover on every load: each token is a distinct cache key for both the CDN and the browser, so covers are re-downloaded every visit. Reusing the same signed URL until near expiry (or a public bucket where no per-user restriction exists) makes them cacheable. For PDFs, pdf.js range loading renders the first page without downloading the whole file if the server and CORS headers allow it.

### Cited Findings
- All objects are CDN-cached; `cf-cache-status: HIT/MISS` shows the outcome; a node can evict an object not requested for a while regardless of cache-control. — [Supabase Storage CDN fundamentals](https://supabase.com/docs/guides/storage/cdn/fundamentals)
- Public buckets have a higher hit rate; in private buckets permissions are checked per object and user, so a different user's request is a miss as well. — [Supabase Storage CDN fundamentals](https://supabase.com/docs/guides/storage/cdn/fundamentals)
- Smart CDN is enabled automatically on Pro and above; the CDN caches as long as possible and revalidates when the object changes or is deleted, with up to 60 seconds propagation. Browser caching is separate and set by `cacheControl` at upload; the default browser TTL is about 1 hour. CDN invalidation does not refresh browser copies. — [Supabase Storage Smart CDN](https://supabase.com/docs/guides/storage/cdn/smart-cdn)
- Cache busting: upload to a new path, or add a unique query parameter and increment it per update, which permits a long browser cache (e.g. one year). — [Supabase Storage Smart CDN](https://supabase.com/docs/guides/storage/cdn/smart-cdn)
- Signed URLs: each has a unique `token`, cached separately; the first request per URL is a miss, repeats of the same URL are hits. Generating a new signed URL per request means the cache never warms and every request hits the origin. Without per-user restrictions a public bucket gives better hit rates. `expiresIn` and cache TTL are independent; an expired token's cached response persists until the CDN duration ends. — [Supabase Storage Smart CDN](https://supabase.com/docs/guides/storage/cdn/smart-cdn)
- Authenticated endpoint: the CDN caches responses based on access at request time. — [Supabase Storage Smart CDN](https://supabase.com/docs/guides/storage/cdn/smart-cdn)
- Image transformations: Pro plan or above; 100 origin images per billing cycle included, then $5 per 1,000 origin images. URL form `/storage/v1/render/image/public/<bucket>/<file>?width=500&height=600`. Options: width/height 1–3000, quality 20–100 (default 80), resize `cover` (default)/`contain`/`fill`, automatic WebP when the client supports it (AVIF not yet), `format: 'origin'` to opt out. Limits: 50 MB, 110 MP. `transform` works with `getPublicUrl`, `download()` and `createSignedUrl()`; for signed URLs the transform is embedded in the token. — [Supabase Storage image transformations](https://supabase.com/docs/guides/storage/serving/image-transformations)
- pdf.js "may automatically start using HTTP Range Requests" to load only what visible pages need; this depends on browser support and the server returning range headers; cross-origin use needs CORS and the `Access-Control-Expose-Headers` issue is called out; "use web-optimized PDF output / linearization" is recommended; "in most of the cases, the vital data of a PDF document is located at the end." — [pdf.js FAQ](https://github.com/mozilla/pdf.js/wiki/Frequently-Asked-Questions)
- `getDocument` parameters: `rangeChunkSize` "maximum number of bytes fetched per range request. The default value is 65536 (= 2^16)"; `disableRange` default `false`; `disableStream` default `false`; `disableAutoFetch` ("Disable pre-fetching of PDF file data") default `false`, and streaming must be disabled for it to work correctly; `withCredentials` default `false`. — [pdf.js src/display/api.js](https://raw.githubusercontent.com/mozilla/pdf.js/master/src/display/api.js)

### Inferences
- Making signed URLs cacheable without changing access control: cache `{path → signedUrl, expiresAt}` in memory and localStorage, reuse until about 80% of `expiresIn`, and sign in one batch with `createSignedUrls([...])` instead of one call per book. Longer `expiresIn` (hours to days) means more reuse. The same URL string is what lets the browser HTTP cache and the CDN serve repeats.
- If the app currently calls `supabase.storage.download()` and makes blob URLs, every visit re-downloads through `fetch` with an Authorization header; browser HTTP caching then depends on `cacheControl` and is not shared with `<img>` requests. Using a stable signed URL as `<img src>` (plus `loading="lazy"`, `decoding="async"`, width/height attributes) lets the browser cache and prioritise.
- Covers are immutable in practice: uploading with `cacheControl: '31536000'` (and a new path on replacement) makes repeat visits serve from disk cache with no request. This only affects new uploads; existing objects keep their stored cache-control until re-uploaded or their metadata is updated.
- Image transformations would shrink cover bytes substantially but cost money past 100 origin images and require Pro, and a transformed image is a visually different (resized, re-encoded) asset. Free alternative that changes nothing visible: generate a thumbnail at upload time on the client and store it beside the original (affects new uploads only).
- PDFs: passing a URL (not a pre-downloaded ArrayBuffer/blob) to `getDocument` is what enables range and streaming. If the app does `storage.download()` then hands pdf.js the bytes, the whole file must arrive before page 1 renders. A signed URL plus default settings lets pdf.js stream and render early. Setting `disableAutoFetch: true` with `disableStream: true` avoids downloading the rest of the file in the background, which saves data but makes later pages wait; leaving defaults keeps current "whole book available" behaviour. For features that need the whole file (text extraction, TTS over the full book, figures), keep auto-fetch on.
- Non-linearised PDFs keep the cross-reference table at the end, so range support matters most for them; linearising would require rewriting stored files and is out of scope for a no-behaviour-change pass.

### Gaps
- Whether Supabase Storage responses expose `Accept-Ranges`, `Content-Range` and `Content-Length` to cross-origin JS via `Access-Control-Expose-Headers` (required for pdf.js range loading across origins) was not confirmed by any page fetched. Verify with a `curl -I -H "Range: bytes=0-1"` against a signed URL and by watching for 206 responses in DevTools.
- The default `cacheControl` value in supabase-js `upload()` ('3600') is from memory; the Smart CDN page only says the default browser TTL is "typically about 1 hour".
- No official discussion was found on whether `createSignedUrl` returns a different token on every call; the Smart CDN page's "Generating a new signed URL per request means the cache never warms" implies it does.
- No measured byte savings for transformed covers were found.

## 7. Realtime: connection cost on startup, lazy channels

### Takeaway
No primary source quantifies the startup cost of opening the Realtime WebSocket; the safe, behaviour-preserving pattern is to subscribe after first paint and only for views that need it.

### Cited Findings
- Limits: concurrent connections 200 (Free) / 500 (Pro) / 10,000 (Pro without spend cap, Team); 100 channels per connection; channel joins per second 100 / 500 / 2,500; messages per second 100 / 500 / 2,500. Postgres-change payloads are capped at 1,024 KB; at the limit only fields of 64 bytes or less are included. — [Supabase Realtime limits](https://supabase.com/docs/guides/realtime/limits)

### Inferences
- supabase-js opens the WebSocket on the first `channel().subscribe()`, not at `createClient()`, so an app that never subscribes pays nothing. If channels are subscribed inside startup providers, the socket handshake (DNS is shared, but TLS + upgrade + join) competes with the data requests for bandwidth and main-thread time. Deferring `subscribe()` until after the first data render (e.g. `requestIdleCallback`/`setTimeout`) keeps live updates identical apart from a sub-second later start, with one caveat: changes made between the initial fetch and the subscribe are missed in both designs unless a refetch follows subscription.
- Multiple logical subscriptions should share one channel where possible; each channel join counts against the joins-per-second limit.

### Gaps
- No measured connection/handshake cost found. The claim that `postgres_changes` runs an RLS check per subscriber on a single thread (from the Realtime Postgres Changes guide) was not on the page fetched; unverified here.

## 8. Edge Functions: cold starts, region, streaming, CORS preflight

### Takeaway
Preflight caching is the cheapest fix: Supabase's default CORS headers have no `Access-Control-Max-Age`, so browsers re-preflight after 5 seconds, adding a round trip to most chat and TTS calls. Cold-start numbers from Supabase are relative only; absolute figures are third-party and inconsistent.

### Cited Findings
- `Access-Control-Max-Age` default is 5 seconds; caps: Firefox 24 hours (86400), Chromium 2 hours (7200) since v76 (10 minutes before). It caches the preflight result (`Access-Control-Allow-Methods` / `-Headers`). — [MDN: Access-Control-Max-Age](https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/Access-Control-Max-Age)
- Supabase's recommended `corsHeaders` (both the `@supabase/supabase-js/cors` import for v2.95.0+ and the older hard-coded `_shared/cors.ts`) contain Allow-Origin, Allow-Headers and Allow-Methods but no `Access-Control-Max-Age`. Browsers send an `OPTIONS` preflight before calling the function. — [Supabase Edge Functions CORS](https://supabase.com/docs/guides/functions/cors)
- Limits: function size 20 MB (CLI bundle) / 5 MB (server-side bundle); 256 MB memory; 2 s CPU time (excluding async I/O); wall clock 150 s Free / 400 s Pro+; 150 s request idle timeout (504 if no response is sent in time). — [Supabase Edge Functions limits](https://supabase.com/docs/guides/functions/limits)
- Functions run in the region closest to the user by default; pin to the database region for functions doing many database/storage round trips via `supabase.functions.invoke(name, { region: FunctionRegion.UsEast1 })`, the `x-region` header, or the `forceFunctionRegion` query parameter (for cases where a header cannot be added). Verify with the `x-sb-edge-region` response header. A forced region is not rerouted during an outage. — [Supabase Edge Functions regional invocations](https://supabase.com/docs/guides/functions/regional-invocation)
- Supabase announced (July 2025) "up to 97% faster cold starts" for functions with heavy setup (large dependencies, start-up preparation). — [Supabase on DEV: Persistent storage and 97% faster cold starts](https://dev.to/supabase/persistent-storage-and-97-faster-cold-starts-for-edge-functions-516f)

### Inferences
- Adding `'Access-Control-Max-Age': '7200'` (Chromium cap; Firefox honours up to 86400) to the OPTIONS response removes the preflight round trip from every call after the first within the window. It is a header-only change with no behavioural effect. Preflight cache entries are per URL (and method/headers), so each function gets its own entry.
- The same preflight applies to PostgREST and Storage calls because they carry `apikey`/`Authorization` headers; those responses' CORS headers are controlled by Supabase's gateway, not the app, so their max-age cannot be tuned from the client. Check the actual value in DevTools on an OPTIONS response.
- Calls made directly from the browser to model providers also preflight; that is controlled by the provider.
- Streaming first byte: a function that returns a `ReadableStream` (SSE) immediately and writes as upstream tokens arrive keeps time-to-first-token equal to upstream latency plus one hop; anything awaited before returning the Response (auth lookup, entitlement query, history fetch) delays first byte. Running those awaits in parallel (`Promise.all`) and returning headers early is behaviour-preserving.
- Cold starts: keep imports minimal and lazy (`await import()` for rarely used paths), avoid top-level work. A warm-up ping on app start (fire-and-forget request to the chat and TTS functions while the library loads) hides a cold start behind time the user is already spending; it costs an invocation per session.
- For a function that mostly proxies to a model provider, the default nearest-region placement is right; for one that does several database queries first, pinning near the database may win. Measure both, as the docs advise.

### Gaps
- No official absolute cold-start durations were found. Third-party figures conflict (50–200 ms for small functions, 400 ms median, ~800 ms with an npm import) and are not clearly sourced; do not cite as fact.
- No web.dev / developer.chrome.com page on preflight cost was fetched; MDN is the source for max-age behaviour.

## 9. Perceived performance patterns with evidence

### Takeaway
Skeletons suit full-page loads between roughly 1 and 10 seconds; under 1 second show nothing. The stronger move is to not wait at all: render cached data, prefetch on intent, and keep previous data on screen during refetch.

### Cited Findings
- Thresholds: under 1 second no skeleton or spinner is needed (adding one can feel jarring); skeleton screens are appropriate for full-page loads under 10 seconds; spinners suit a single module at about 2–10 seconds; "Anything above 10 seconds requires an explicit estimation of duration" (progress bar). — [Nielsen Norman Group: Skeleton Screens 101](https://www.nngroup.com/articles/skeleton-screens/)
- Claimed benefits: reassure users the page is working, give an impression of a shorter wait, reduce cognitive load by previewing structure. Frame-only skeletons (header/footer/background) are not recommended; animation can distract; skeletons "do not replace performance-optimization efforts." — [Nielsen Norman Group: Skeleton Screens 101](https://www.nngroup.com/articles/skeleton-screens/)
- NN/g cites one study (Mejtoft, Långström, Söderström 2018, "The effect of skeleton screens") without reporting its findings; the benefits are presented as reasoning rather than measured results. — [Nielsen Norman Group: Skeleton Screens 101](https://www.nngroup.com/articles/skeleton-screens/)
- Prefetch on intent: `onMouseEnter` / `onFocus` handlers calling the query client with a `staleTime` so it only fires when data is older than that. — [TanStack Query: Prefetching](https://tanstack.com/query/v5/docs/framework/react/guides/prefetching)

### Inferences
- Replacing the full-screen "Loading…" with the app shell plus a library-shaped skeleton is a visual change to the loading state only; it changes no feature. With a local cache (section 5) the skeleton is seen only on first-ever load.
- On touch devices there is no hover; `onPointerDown`/`onTouchStart` gives roughly the tap duration (commonly cited as about 100 ms) as a head start for opening a book (sign URL, start PDF fetch, load pdf.js chunk).
- Optimistic updates already present in hand-written state should be kept; adding new ones changes failure behaviour (rollback paths) and so falls outside a strict no-behaviour-change pass unless rollback is implemented.

### Gaps
- The evidence base for skeleton screens is thin: no quantitative result was obtained in this session, and NN/g does not report one.
- No source fetched for measured benefit of hover/touchstart prefetch or for `placeholderData: keepPreviousData` (docs not fetched; semantics from memory, unverified).
