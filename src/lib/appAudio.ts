// Is the app itself making a sound that the microphone would hear?
//
// Hands-free now runs on every tab, so a book being read aloud on the Read
// tab would be taken for the user talking. useReadAloud reports its own audio
// (isAudioActive); everything else that plays registers here.

const holders = new Set<unknown>();
const subs = new Set<(busy: boolean) => void>();

function set(key: unknown, on: boolean): void {
  const was = holders.size > 0;
  if (on) holders.add(key); else holders.delete(key);
  const now = holders.size > 0;
  if (was !== now) for (const cb of Array.from(subs)) cb(now);
}

/** Something without one audio element of its own (the read-along player). */
export function holdAppAudio(key: string, on: boolean): void { set(key, on); }

export function appAudioBusy(): boolean { return holders.size > 0; }

export function onAppAudio(cb: (busy: boolean) => void): () => void {
  subs.add(cb);
  return () => { subs.delete(cb); };
}

const tracked = new WeakSet<HTMLMediaElement>();

/** Follow one audio element for as long as it lives. */
export function trackAudio<T extends HTMLMediaElement>(el: T): T {
  if (tracked.has(el)) return el;
  tracked.add(el);
  // Listeners sit on the element itself: one that is taken off the page is
  // paused by the browser, and the document no longer hears about it.
  el.addEventListener("playing", () => { if (!el.muted) set(el, true); });
  for (const t of ["pause", "ended", "error", "emptied"]) el.addEventListener(t, () => set(el, false));
  return el;
}

// Players that are part of the page (a video in a reply) are picked up the
// first time they play. Media events don't bubble, but capture sees them.
if (typeof document !== "undefined") {
  document.addEventListener("playing", (e) => {
    const el = e.target;
    if (!(el instanceof HTMLMediaElement) || tracked.has(el)) return;
    trackAudio(el);
    if (!el.muted) set(el, true);
  }, true);
}
