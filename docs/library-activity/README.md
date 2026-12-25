# Library activity: what you opened, for how long, and what you never touch

2026-12-25

Chat could not say which of four books had been opened or for how long. It was
not a notebook problem: the app recorded nothing except a last page number, on
each device. Now every book has a reading record, and no notebook is involved.

| Where | What |
| --- | --- |
| Chat | `library_activity`: opened or not, times opened, time reading and listening, last seven days, page, last used, days idle. Works with nothing loaded. |
| Library cards | A paper band says **Not opened**. A book unused for 60 days loses its colour and gets a moon. Every card says when it was last used and how long you have spent on it. |
| All books | Filters: Not opened, In use, Quiet, Not on a shelf. New sort: Last used. |
| Book info | Reading, listening and times opened. List view has the same. |
| Tidy up | The Library asks "Still want these?" when three or more books were never opened in 30 days or not used in 90. Keep (six months' peace) or Trash (with Undo). "Not now" waits 14, then 30, then 90 days. There is a switch to stop it. |

## How time is counted (`src/lib/readingClock.ts`)

The page must be on screen and touched within the last 3 minutes. Listening
counts with the screen off. One step never credits more than 90 seconds, so a
sleeping laptop adds nothing. KOReader caps time per page the same way.

## How it is stored (`src/lib/readingLog.ts`)

On the device first, then the account. Each device writes only its own rows and
writes whole-day totals, never increments, so retries and two devices at once
cannot lose or double time. Time is settled on `visibilitychange`, the last
event a phone reliably delivers. `fetchLater` was considered and not used:
Chrome only, and the local copy already covers a lost upload.

**The account half needs `supabase/migrations/20261225120000_book_activity.sql`
applied.** Until then each device keeps its own numbers, and uploads them once
the table exists.

## Honest limits

- Reading before this shipped was never timed. A saved page or a highlight
  proves a book was opened, so it shows as "Opened before", with no time.
- A book opened earlier on another device looks unopened until that device has
  opened the updated app and the migration is applied. The tidy-up list says so.
- Never run signed in, on a real phone, or with a real model.
