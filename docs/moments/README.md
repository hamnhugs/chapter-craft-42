# Moments: notes that keep the whole exchange

Holding a reply used to save its words alone, in a side list that search and
Chat could not read. A **moment** keeps the question, the answer and the place
in the book, as one ordinary note.

## Keeping one

- **Keep** on any message (or hold it): `lib/moments.ts` pairs the question
  with its answer, finds the place, and saves to the open notebook. With none
  open it goes to a notebook called Moments, made the first time.
- **Keep this part** on selected words keeps the question with only those words.
- **"Save that"** to Chat: Chat writes the note as before, and the app folds
  the question and answer it came from into it, word for word.

The place is never guessed. In order: the words a page link in the reply
carries, words the reply quotes, a page it names, then the page open in the
reader (only for something said just now). Each is looked up in the book's own
text, and the one that is really there is kept. Nothing found: the moment is
saved without a page. No AI call is made, so keeping a moment costs nothing.

The card under the message opens the note, or goes straight to the page.

## Asking your notes

Every message already looks through the open notebooks first. A message that
asks about notes ("what did I save about sleep?", "in my notes…") now looks
through **all** of them for that turn, also when no notebook is open
(`asksAboutNotes`). The Ask box on Notebooks → All notes sends the question
that way.

## Browsing

Notebooks → **All notes** lists every note, newest first, by book or moments
only. The button on the right opens the book at that spot.

## Covers

A notebook shows the covers of up to three books its notes point at, most
notes first (`lib/notebookCovers.ts`). Without any it keeps its own colour.

No database change. Older quick notes stay where they were, in the Voice notes
panel.
