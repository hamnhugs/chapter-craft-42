# Upload sends you to Chat / refresh loses your tab (2026-12-17)

## What happened
1. **Every reload landed on Chat** — `AppContext` always started on `"chat"`.
2. **Unasked-for reloads hit during uploads.** Two causes, both end in a reload:
   - *Deploy skew.* A tab or the app left open overnight still runs yesterday's
     build. Each deploy renames the code files, so the first thing that loads a
     new file (pdf.js for the upload's title/cover, a lazy screen) gets a 404 and
     `lib/lazyFresh.ts` reloads onto the new build. That's why it was the *first*
     try of the day and the second try worked.
   - *Android memory kill.* While the file picker (or camera) is in front, Android
     may kill the page and reload it on return. A large file makes it more likely.

## Fix
- `src/lib/tabMemory.ts`: the tab is kept in sessionStorage (reload) and in
  localStorage with a 30-minute limit (Android app page killed). An open
  notebook comes back as the Notebooks list. A launch tomorrow still opens Chat.
- `lazyFresh.refreshOnReturn()` (mounted in `Index.tsx`): after 10+ minutes
  hidden, coming back checks for a new build and moves onto it *before* you
  touch anything.
- `lazyFresh.holdReloads()`: Library's upload holds reloads; a pending reload runs
  when the upload finishes, so picked files are never thrown away.
- Tests: `src/test/tabMemory.test.ts`.

## Not done (research notes, Dec 2026)
- **Vercel Skew Protection** keeps old builds' files reachable, but it needs a Pro
  plan, and a plain Vite SPA has to set the `__vdpl` cookie itself (Routing
  Middleware). Its default max age is 12h, so it would need raising for
  overnight tabs. https://vercel.com/docs/skew-protection
- **Large files:** `probePdf` reads the whole file into memory (`arrayBuffer()`),
  and storage uploads are single-shot. Better: pdf.js `range` transport over
  `file.slice()` with `disableAutoFetch` + `disableStream`, and Supabase
  resumable (TUS) uploads above 6 MB.
  https://supabase.com/docs/guides/storage/uploads/resumable-uploads
- **Native app:** handle `onRenderProcessGone`. Always answer the file-chooser
  callback (`onReceiveValue(null)`) after the Activity is recreated.
