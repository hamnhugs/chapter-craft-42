# When was this note entered?

Notes showed no date except inside "More", and what was there was wrong.

## What the stored dates really mean

| Column | What it is | Used for |
|---|---|---|
| `knowledge_entries.created_at` | When this **row** was written. A correction writes a new row, so on a corrected note it is the correction. | "Added", or "Corrected" if there is a retired row behind it |
| retired row's `created_at` | The day it was first entered. Matched when the retired row's `valid_to` equals the new row's `created_at` (one transaction). | "Added" on a corrected note |
| `knowledge_entries.updated_at` | Moved by the app's own upkeep too: search vectors, the nightly summary, refiling, reviews. | Nothing. The old "Last changed" line is gone, and the list no longer sorts by it |
| `notes.updated_at` (voice notes) | No trigger; only an edit in the panel moves it, from now on. | "Edited" |

A normal in-place edit of a notebook note leaves no trustworthy stamp, so none
is claimed. Showing "Edited" there would need a new column (a migration).

## What changed

- `src/lib/noteDates.ts`: all the date logic. `src/components/NoteDate.tsx`:
  the one component. Friendly text, exact on hover and for screen readers, tap
  for exact where it isn't inside another button. Redraws at midnight and on
  waking.
- Dates in the notebook list, open note, clashing notes, files list, saved-note
  card, voice notes and Daily recall (after the answer is shown).
- Newest / oldest first, remembered. No day headings: each row has its date.
- Old device-only voice notes keep their real date when they are copied over.
- Chat: every message carries the local date, time and zone (it had none);
  the notes list and note tools give dates; `search_wiki` takes `saved_from` /
  `saved_to`. The clock rides with the message, not in the cached instructions.

## Why this wording

Design systems agree on relative wording for recent items, absolute for older,
and the exact time always reachable:
[Primer](https://primer.style/product/components/relative-time/guidelines),
[Cloudscape](https://cloudscape.design/patterns/general/timestamps/),
[Atlassian](https://atlassian.design/content/date-time). A `title` alone does
not reach touch screens, hence tap. "3 hours ago" was avoided: it goes stale.

## Check

`npx vitest run src/test/noteDates.test.tsx`; pictures: `shoot-notes.mjs`.
Never run signed in, with a real model, or on a phone.
