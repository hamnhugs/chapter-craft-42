// Asking the BookWorm to react to something that is not the conversation
// itself: a calendar card arriving, a task ticked off, a time moved.
//
// An event, not a ref, because the things that ask (a chat tool, a card deep
// in the transcript, the live widget) have no line to the worm and should not
// need one. With the worm hidden nothing is listening and nothing happens.
//
// The rules these are held to (reports/Chat calendar widget design.md): the
// worm never makes anyone wait, it only reacts inside a turn the person
// started, and a full celebration is for something FINISHED, not for every tap.

export type WormGesture =
  /** A card just came in: a small "here you go". */
  | "present"
  /** Something was finished. */
  | "cheer"
  /** A time was moved or changed: one bite. */
  | "chew"
  /** A change did not go through. */
  | "oops";

export const WORM_GESTURE_EVENT = "cc-worm-gesture";

export function wormGesture(gesture: WormGesture): void {
  try {
    window.dispatchEvent(new CustomEvent(WORM_GESTURE_EVENT, { detail: { gesture } }));
  } catch {
    /* non-browser */
  }
}
