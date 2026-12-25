/** Wormholes: links from the page being read to pages in the reader's OTHER
 *  books. See docs/wormholes/README.md. */

/** One ~60-word piece of a book, the unit that is embedded and compared. */
export interface Passage {
  bookId: string;
  chapterId: string;
  /** Offset of `text` in the chapter's text. */
  start: number;
  /** Estimated from the chapter's page range; the reader finds the words. */
  page: number;
  text: string;
}

export interface FoundPassage extends Passage {
  score: number;
  /** The end of the passage before it, for context only. */
  before: string;
  /** The start of the passage after it, for context only. */
  after: string;
}

/** An idea on the page, with the words that make it. */
export interface Claim {
  /** Verified: these words are on the page. */
  quote: string;
  claim: string;
  /** What someone who disagrees would write. Searched for as well. */
  opposite: string;
}

export type LinkKind = "clash" | "echo";

/** A link that survived every check. */
export interface Wormhole {
  id: string;
  kind: LinkKind;
  /** The one yes/no question both passages answer. */
  question: string;
  here: { bookId: string; page: number; quote: string; answer: Answer };
  there: { bookId: string; page: number; quote: string; answer: Answer };
  foundAt: number;
}

export type Answer = "yes" | "no" | "silent";
