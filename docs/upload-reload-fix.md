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

## Also built (same day)
- **Big books upload in resumable 6 MB pieces** (`src/lib/resumableUpload.ts`,
  Supabase's TUS endpoint on the direct storage host). A dropped piece is retried.
  After a reload, picking the same file carries on where it stopped (kept 23h).
  Storage reassembles the pieces into the same single PDF, so chapters are
  unaffected. If the resumable route fails for any reason, the old one-shot
  upload runs. Written by hand (three requests) rather than adding tus-js-client.
  Tests: `src/test/resumableUpload.test.ts`.
- **Big PDFs are read in ranges** for title/cover/page count
  (`openPdfBlob` in `src/lib/pdfjsLazy.ts`). Checked on real books: a 58 MB
  textbook read 22 MB and a 15 MB book read 1.8 MB. Page counts and titles
  were the same as a full read.
- **`vite:preloadError`** (main.tsx) goes through the same held reload.
- **Android app 4.1** (`MainActivity.kt`): `onRenderProcessGone` no longer takes
  the app down. It answers any open file picker and restarts the page, and the
  site brings back the tab. versionCode 3.

## Not built
- **Vercel Skew Protection** keeps old builds' files reachable, but it needs Pro.
  A plain Vite SPA also has to set the `__vdpl` cookie through Routing
  Middleware, and the default max age is 12h. The return-to-app check covers the
  overnight case for free. https://vercel.com/docs/skew-protection
- None of this has run signed-in against real Supabase storage or on a real
  phone yet.
