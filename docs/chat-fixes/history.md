# Chat history: staying cleared, surviving a refresh (2026-12-28)

Reported: a cleared chat sometimes comes back; a whole conversation sometimes
disappears after a refresh.

## What was wrong

Each line was reproduced on the live version (75ceea0) in the real signed-in app
against a stand-in account: `node docs/chat-fixes/history.mjs` (`DIST=` picks the
build). All eight scenarios failed before and pass now.

Coming back after a clear:
- A message still being saved when Chat was cleared landed after the delete.
- A clear that failed was only logged; the screen said "Chat cleared" anyway.
- Other tabs and devices were never told. The delete listener was empty, and
  could not have worked: Supabase sends deletes with the row's id only, so one
  filtered by user never arrives.
- By reading, not reproduced: a background summary or web search finishing after
  the clear put old talk back.

Gone after a refresh:
- A failed read of the history was shown as an empty chat, with no retry.
- A failed save was only logged, so it was there until the refresh.
- History replaced, instead of joining, anything said while it loaded.
- By reading: with no valid sign-in the client asks as nobody and gets an empty
  list and no error; a stopped reply was never saved; and text with a NUL or half
  an emoji could never be saved.

Ruled out: missing database columns. The live database has all of them. (The code
did check for the wrong error on inserts, PGRST204, now handled.)

## How it works now

- `src/lib/chatOutbox.ts`: saves, clears and take-backs are one queue, kept on
  the device first and sent in order, retried until they land. A clear drops the
  saves ahead of it and runs before those behind it. No clocks are compared.
- `src/lib/chatReconcile.ts`: a clear is announced on the realtime channel; that,
  a reconnect, and coming back to the app make a device ask the account which of
  its messages still exist, and drop the rest. Tabs of one browser know at once.
- `src/lib/chatDb.ts`: an answer only counts if the right person was signed in
  before and after it. A failed read retries and says so.

No migration. Rule for new code: write chat messages only through the outbox, and
check `clearedSince()` before adding to the transcript after a wait.

## Limits

- A clear made offline is carried out on reconnecting, and then also takes
  anything another device said in between.
- A reply cut off by a refresh before it finished is still lost.
- A device still running the old version does not announce its clears; others
  notice when they are next brought to the front.
- Never run against the real account, a real phone or a real model.

Sources: [Supabase: Postgres Changes](https://supabase.com/docs/guides/realtime/postgres-changes),
[its filters](https://supabase.com/docs/guides/realtime/postgres-changes-filters),
[empty results under RLS](https://supabase.com/kb/troubleshooting/why-is-my-select-returning-an-empty-data-array-and-i-have-data-in-the-table-xvOPgx),
[offline-first patterns](https://alamb-hex.github.io/blog/2026/01/21/building-true-offline-first-pwas).

# Still disappearing sometimes (2027-01-02)

Reported again. Five ways it could still look gone were found by reading the
code; none could be tied to the report for certain, and all are fixed:

1. **Chat opened on its empty page** until the history had downloaded, and for
   as long as the connection was bad. The last 60 messages are now kept on the
   device and shown at once; the account's answer replaces them.
2. **An answer that broke off part-way was replaced by the error.** What had
   been said now stays, marked as cut off, and is saved.
3. **Closing the app in the middle of an answer lost it.** It is noted down
   every second and a half, found on the next open, and saved. If its question
   is gone (the chat was cleared), it is dropped.
4. **One message that could not be drawn took down all of Chat**, on every
   open. Now only that message falls back to its plain words.
5. **A message taken back on another device could look like a clear** when it
   was the oldest of the hundred asked about, and took older ones off the
   screen. The ones before it are now checked first.

`src/lib/chatKeep.ts` (copy and draft), `src/components/MessageGuard.tsx`. The
copy stays in this browser and goes with a clear or a sign-out. Two cases were
added to `history.mjs`; they have not been run yet (no browser where this was
written).
