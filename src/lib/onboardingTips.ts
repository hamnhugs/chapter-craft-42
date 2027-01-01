// What Bookworm says the first time each tab is opened.
//
// The rules these are written to (docs/onboarding-and-notebooks.md):
//   · two steps at most, in words a nine-year-old can read
//   · each step is one thing you can do right now, on this screen
//   · a step may point at a real control (`target`, a CSS selector); when the
//     control isn't on screen the step still reads on its own
//
// `target` uses `data-tour` hooks so a restyle can't silently break a tour.

import type { TipId } from "@/lib/onboarding";

export interface TipStep {
  title: string;
  body: string;
  /** CSS selector of the control this step is about. */
  target?: string;
}

export interface TabTip {
  /** Screen-reader name for the tour. */
  name: string;
  steps: TipStep[];
}

export const tourTarget = (name: string) => `[data-tour="${name}"]`;

export const TAB_TIPS: Record<TipId, TabTip> = {
  library: {
    name: "Library tour",
    steps: [
      { title: "Your books live here", body: "Tap Add books and pick a file. A YouTube link works too.", target: tourTarget("add-books") },
      { title: "Tap a book", body: "Read it, or ask me about it. If it is on a shelf, tap the shelf first." },
    ],
  },
  chat: {
    name: "Chat tour",
    steps: [
      { title: "I take notes for you", body: "Say “save that” and I keep it here. Tap + to use more than one notebook.", target: tourTarget("counsel-notebooks") },
    ],
  },
  viewer: {
    name: "Read tour",
    steps: [
      { title: "I keep your place", body: "Come back any time. The book opens where you left off." },
      { title: "Hold and drag on words", body: "You can mark them, ask me about them, or save them." },
    ],
  },
  wikis: {
    name: "Notebooks tour",
    steps: [
      { title: "Your notes live here", body: "Make one notebook for each thing you want to learn. Tap New to start.", target: tourTarget("new-notebook") },
      { title: "Find any note", body: "Type a word here. I look in all of your notebooks.", target: tourTarget("notebook-search") },
    ],
  },
  wiki: {
    name: "Notebook tour",
    steps: [
      { title: "Tap a note", body: "Read it, change it, or jump to its page in the book." },
      { title: "Three questions a day", body: "I ask about your notes, so they stay in your head.", target: tourTarget("daily-recall") },
    ],
  },
  settings: {
    name: "Settings tour",
    steps: [
      { title: "You can skip all this", body: "Look here when you want a new voice, a new look, or a new brain for me." },
    ],
  },
};
