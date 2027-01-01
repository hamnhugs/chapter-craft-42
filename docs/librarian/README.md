# The automatic librarian (2027-01-01)

It looks at all your books, decides on a few well-named shelves, puts every
book on one, and from then on files new books. You can put it all back.

| Where | What |
| --- | --- |
| `src/lib/librarian/sort.ts` | plan shelves, then place books; every answer checked; split big, fold small |
| `src/lib/librarian/change.ts` | the change as differences, applying it, undoing it |
| `src/lib/librarian/memory.ts` | on/off, what was done by hand, undo, log; device + `library_librarian` table |
| `src/lib/librarian/librarian.ts` | the job runner: tidy, file, undo |
| `src/hooks/useLibrarian.ts` | screen hook, and the keeper that starts work by itself |
| `LibrarianSheet`, `LibraryViewSwitch`, `LibraryCovers`, `src/lib/libraryView.ts` | what you see |
| `manage_shelf` actions `organize`, `undo_organize` | asking Chat to do it |
| `docs/librarian/check.mjs` | the real app with a made-up library; about a minute |

## Rules

- One full tidy by itself: 6+ books, your own model key, Library open. Then only
  new books are filed. Everything else waits to be asked.
- That first tidy may rename, merge and remove the shelves that are there. What
  you move, make or name **after** this version arrived is never touched, on any
  device; neither are shelves about a person, a project or a time.
- "Put back" restores the shelves themselves (same ids) and leaves alone what you
  changed since. It also switches the librarian off.
- The way back is saved before the first write, so closing the app in the middle
  can be put right. A failed move is taken back.
- Money: at most two tidies are begun without being asked, over all devices; after
  a failure it rests an hour, also across reloads and windows. A book it could not
  place is asked about again only when its title or summary changes.
- It never starts while the account's memory cannot be read.
- Shelves numbered (`sort_index`) 1000 and up are the librarian's; -1 means "asked
  to keep off".

## Three views

Shelves, Covers, List. The switch is drawn outside all of them, so none can hide it.

## Where it comes from

Plan first, then place on a closed list: TnT-LLM (arxiv 2403.12173), TopicGPT
(2311.01449), Clio (2412.13678), batch sizes (2604.03684), SHiFT (2610.24624);
NN/g on spatial memory and modes; Microsoft's human-AI guidelines. The numbers in
sort.ts (shelf count, 25 per batch, smallest and biggest shelf) are judgement, not
measured.

## Not tried

A real model, a real account, a real phone. Without migration
20270102120000_library_librarian the choices stay on each device.

Also fixed here: restoring from the Trash asked for the dropped column
books.folder_id and always failed; with "reduce motion" on, books still hopped.
