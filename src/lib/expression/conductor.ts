/**
 * One thing at a time.
 *
 * A reply can have six words that act, a film and a sticker. All at once it is
 * noise; in reading order, each starting as the last one lands, it is a
 * performance. Each bubble has one conductor. It waits until a word is on
 * screen, and while a voice is reading the bubble it hands the baton to the
 * voice: words then act as they are spoken.
 */
export interface Player { el: HTMLElement; /** Runs the act; says how long it takes. */ play: () => number; text: string; done: boolean }
const GAP_MS = 140;

export class Conductor {
  private players = new Set<Player>();
  private timer: ReturnType<typeof setTimeout> | null = null;
  private busyUntil = 0;
  private spoken: ReturnType<typeof setTimeout>[] = [];
  /** Dents the bubble: set by its skin. */
  onHit: ((el: HTMLElement, force: number) => void) | null = null;
  constructor(public live: boolean) {}

  add(p: Player): () => void {
    this.players.add(p);
    if (this.live && !p.done) this.soon(30);
    return () => { this.players.delete(p); };
  }
  hit(el: HTMLElement, force: number): void { this.onHit?.(el, force); }

  private soon(ms: number): void { if (!this.timer) this.timer = setTimeout(() => { this.timer = null; this.next(); }, ms); }
  private next(): void {
    const now = performance.now();
    if (now < this.busyUntil) { this.soon(this.busyUntil - now); return; }
    const waiting = [...this.players].filter((p) => !p.done && p.el.isConnected).sort((a, b) => (a.el.compareDocumentPosition(b.el) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1));
    if (!waiting.length) return;
    const p = waiting.find((w) => onScreen(w.el));
    if (!p || document.hidden) { this.soon(350); return; }
    p.done = true;
    const ms = p.play();
    // The next begins while this one is settling, not after it has stopped.
    this.busyUntil = now + Math.min(1500, ms * 0.62) + GAP_MS;
    this.soon(this.busyUntil - now);
  }

  /** A sentence has begun to be spoken: every word in it acts on its syllable,
   *  a touch early, because early reads as intent and late reads as lag. */
  speak(text: string, charsPerSec: number): void {
    this.hush();
    const hay = text.toLowerCase();
    for (const p of this.players) {
      const i = hay.indexOf(p.text.toLowerCase());
      if (i < 0) continue;
      this.spoken.push(setTimeout(() => { if (p.el.isConnected && !document.hidden) { p.done = true; p.play(); } }, Math.max(0, (i / charsPerSec) * 1000 - 120)));
    }
  }
  hush(): void { this.spoken.forEach(clearTimeout); this.spoken = []; }
  stop(): void { this.hush(); if (this.timer) clearTimeout(this.timer); this.timer = null; }
}

function onScreen(el: HTMLElement): boolean {
  const r = el.getBoundingClientRect();
  return r.height > 0 && r.bottom > 0 && r.top < window.innerHeight - 20;
}
