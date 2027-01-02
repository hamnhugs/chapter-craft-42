// Every quiet job BookWorm does by itself, in one list: what it does, why it
// exists, and what it may use. The functions check a job against it, and the
// admin's Background jobs page is drawn from it (src/components/AdminBackground.tsx).
// No Deno here: the app and its tests import this file too.

export interface BackgroundJob {
  id: string;
  name: string;
  what: string;
  why: string;
  /** When it runs, in words. */
  when: string;
  /** Asked for by the app itself, through background-ask. The rest run inside
   *  another function. */
  app?: true;
  /** Needs a model that can see. */
  vision?: true;
  /** Runs without a model. */
  plain?: true;
}

export const BACKGROUND_JOBS: readonly BackgroundJob[] = [
  { id: "chapters", name: "Finding chapters", when: "When a PDF is added",
    what: "Reads the heading lines of a new book and works out its chapters.",
    why: "Chat, notes and the reader all work by chapter. Without them a book is one long block." },
  { id: "gists", name: "Chapter lines", when: "After a book's chapters are found", app: true,
    what: "Writes one line about each chapter, and checks each line against the chapter.",
    why: "Chat uses them to pick the right chapter instead of reading the whole book." },
  { id: "summary", name: "Book summaries", when: "After the chapter lines", app: true,
    what: "Writes a short summary of the book.",
    why: "It shows on the book's card and tells Chat what each book on a shelf is about." },
  { id: "shelf", name: "Shelf summaries", when: "When someone asks for one", app: true,
    what: "Says what the books on a shelf have in common.",
    why: "Chat can tell which shelf a question belongs to." },
  { id: "tags", name: "Tags", when: "When a book is added",
    what: "Gives each new book a category and a few tags.",
    why: "Filters, shelves and the library map are built from them." },
  { id: "librarian", name: "The librarian", when: "When books have no shelf yet", app: true,
    what: "Puts new books on shelves, and arranges a library once when it is big enough.",
    why: "Most people never sort their books, and a pile is hard to find things in." },
  { id: "figures", name: "Pictures in books", when: "When pictures are pulled out of a book", vision: true,
    what: "Looks at each picture and chart in a book and describes it.",
    why: "Chat can find and show the right picture." },
  { id: "chat-summary", name: "Long conversations", when: "When a conversation gets long", app: true,
    what: "Sums up the older part of a conversation.",
    why: "Chat remembers what was said without sending all of it every time, which also costs less." },
  { id: "gif", name: "Picking GIFs", when: "Now and then, when someone on free mode says something fun", app: true,
    what: "Decides whether what someone said deserves a reaction GIF, and which words to search for. Shown at most once in eight replies.",
    why: "A well-timed GIF makes Chat more fun. Small chat models pick badly, so a better one decides." },
  { id: "link-notes", name: "Linking notes", when: "Once a day, for people with new notes",
    what: "Finds notes that belong together and links them.",
    why: "Asking about one idea brings up the others that go with it." },
  { id: "note-lines", name: "Note one-liners", when: "Once a day, for notes without one",
    what: "Writes a one-line version of each note.",
    why: "Notes can be skimmed, and Chat can search them without reading each one." },
  { id: "check-notes", name: "Checking a notebook", when: "When someone asks for a check",
    what: "Looks for notes that repeat, disagree or are out of date.",
    why: "A notebook stays worth trusting as it grows." },
  { id: "video-text", name: "Video to book", when: "When a YouTube video is added",
    what: "Turns a video's words into a book with headings.",
    why: "A video can be read, searched and asked about like any book." },
  { id: "new-prompts", name: "Suggested prompts", when: "Now and then, from questions no prompt fits",
    what: "Notices a kind of question that keeps coming back and drafts a prompt for it.",
    why: "Chat gets better at what each person really uses it for. Nothing is used until they approve it." },
  { id: "pick-models", name: "Choosing the free models", when: "Once a day",
    what: "Reads the list of free models, lets a model rank them, tries them, and keeps the ones that answer.",
    why: "Free models come and go every week. This keeps every job above on good ones without anyone checking." },
  { id: "try-again", name: "Trying again", when: "Every five minutes", plain: true,
    what: "Runs jobs that had no free model to answer them, until one does.",
    why: "A busy or missing model delays a job. It never cancels it." },
];

export const jobById = (id: string): BackgroundJob | undefined => BACKGROUND_JOBS.find((j) => j.id === id);
