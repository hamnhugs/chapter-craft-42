# "I load a book and the AI does not see it"

Checked by capturing the real request the app sends for each way of loading a
book: `npx vite build && node docs/chat-fixes/books.mjs` (about a minute; the
account, the books and the model are stand-ins).

## What was wrong

1. **Opening a book told the screen, not the model.** With nothing picked for
   Chat, the screen says "Now discussing: Walden, 2 chapters loaded". The
   request never said so. If another book had been loaded before, the model was
   even told "Nothing is loaded into this conversation now". Asking Chat to load
   it worked because `set_loaded_books` fills the picked set, which is
   the only thing the prompt looked at.
2. **A loaded book with no chapters hung Chat.** The size count for the context
   bar read `.length` of a missing block and threw; nothing was sent.
3. **One failed download dropped every loaded book**, while the instructions
   still promised their chapters.
4. **A question asked before the library had arrived** (a refresh, a wake into
   hands-free) went out with no book.
5. **One book loaded, another opened:** the model was not told about the open one.

## What it does now

- `src/lib/loadedBooks.ts` is the one answer to "what is loaded": the picked
  books, or else the open book. The prompt and the book block use it.
- An open book rides as its chapter map, not its text. A book picked with Ask
  Chat rides as before: a catalog if it has summaries, full text if not.
- The model is told the book is already loaded and never to ask for it.
- A send waits up to 8 seconds for the library to arrive.
- A book with no chapters, blank pages or a failed download is named with the
  reason. The chat shows "No chapters yet, so Chat can't read it".

## Why a map and not the whole book

Current guidance on tool-using models is to keep light pointers in the request
and fetch text when it is needed, stable parts first and changing parts last:
[Thoughtworks Radar](https://www.thoughtworks.com/radar/techniques/context-engineering),
[Sourcegraph](https://sourcegraph.com/blog/context-engineering),
[Don't Break the Cache](https://arxiv.org/html/2601.06007v2). These were read as
search summaries, not in full. No source was found on where best to state what
is loaded; it stays in the instructions, with a note beside the question only
when it changes.

Not run: a real model, a signed-in account, a phone.
