# The automatic librarian (started 2027-01-01, NOT FINISHED, not live)

Branch `auto-librarian`, worktree ~/Work/chapter-craft-42-librarian.

| Where | What |
| --- | --- |
| `src/lib/librarian/sort.ts` | plan shelves, then place books; every answer checked; split big, fold small |
| `src/lib/librarian/change.ts` | the change as differences, applying it, undoing it |
| `src/lib/librarian/memory.ts` | on/off, what the reader did by hand, undo, log; device + `library_librarian` table |
| `src/lib/librarian/librarian.ts` | the job runner: tidy, file, undo |
| `src/hooks/useLibrarian.ts` | screen hook, and the keeper that starts work by itself |
| `src/components/LibrarianSheet.tsx`, `LibraryViewSwitch.tsx`, `LibraryCovers.tsx`, `src/lib/libraryView.ts` | what you see; the switch replaces "simple library" |
| `manage_shelf` actions `organize`, `undo_organize` | asking Chat to do it |

Rules: one full tidy by itself (6+ books, own model key, Library open), then only
new books are filed. Books moved by hand and shelves made or named by hand are
never touched. Librarian shelves have sort_index >= 1000; -1 means "asked to keep off".

Sources: TnT-LLM (arxiv 2403.12173), TopicGPT (2311.01449), Clio (2412.13678),
batch-size test (2604.03684), SHiFT (2610.24624), NN/g spatial memory and modes,
Microsoft's human-AI guidelines. All numbers in sort.ts (shelf count, 25 per
batch, smallest and biggest shelf) are judgement, not measured.

Also fixed: restoring from the Trash asked for the dropped column books.folder_id.

## Left to do, before it goes live
1. Unit tests for sort.ts, change.ts (make, failure half-way, takeBack) and the keeper.
2. Signed-in browser run. docs/screen-fit/browser.mjs ignores writes: it needs
   POST/PATCH/DELETE for book_folders and book_shelf_members and a faked model
   reply (see docs/chat-fixes/truth.mjs). Look at 360, 476, 956x506, all themes.
3. Scroll movement per theme: NOT STARTED. Shared one is `cc-case-turn` in
   shelf-gallery.css; the fallback (`data-by-hand`) needs the same keyframe shape.
4. Full test suite, build, code review, docs/shelf-gallery + docs/read-on updates.
5. Migration 20270102120000 through Lovable (merge main into new1 first).
