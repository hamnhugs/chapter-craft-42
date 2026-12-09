import React, { useEffect, useLayoutEffect, useRef } from "react";
import "@/styles/themes/rooms.css";
import "@/styles/themes/bookworm-room.css";
import { roomOverride, roomPointer } from "./roomPointer";
import { setRootFlag } from "@/lib/rootFlag";
import { HUM_SELECTOR, roomState, withinHum } from "./bookwormRoomLight";

/**
 * Bookworm Studio's room. Its law is NEON — the signs light the street.
 *
 *  - Tubes hum as you come near. Every panel, card and field has a neon tube
 *    round its edge that is dark until the reader's hand is close; then the
 *    stretch of tube nearest lights, magenta on the left of the hand, cyan on
 *    the right, gold where it is closest. A soft pool of the same light lies
 *    on the page under the hand.
 *  - Bulbs chase round the things worth pressing, things that arrive strike
 *    on like a tube, and the dock is wet pavement (all CSS — bookworm-room.css).
 *  - When the live Vegas sky says rain, it runs down the glass and the
 *    pavement shines harder. At night two klieg beams sweep behind the page.
 *
 * Cost: the hand is followed on rAF and the loop stops when it arrives. The
 * tube position is written to the few elements within reach, in their own
 * coordinates — never to :root, and no background-attachment: fixed, so
 * scrolling repaints nothing extra and it works inside transformed parents
 * and on iOS. Rects are read together, at most every 400 ms or after a scroll.
 * `?room=rain|clear` pins the weather for screenshots.
 */
const TTL = 400;

const BookwormRoom: React.FC = () => {
  const pool = useRef<HTMLDivElement>(null);
  const state = roomState(roomOverride());
  // The pinned weather, where the stylesheet reads it (lib/rootFlag.tsx).
  useLayoutEffect(() => {
    setRootFlag("bw-room", state ?? null);
    return () => setRootFlag("bw-room", null);
  }, [state]);

  useEffect(() => {
    let tubes: { el: HTMLElement; box: DOMRect; lit: boolean }[] = [];
    let readAt = -Infinity;
    let last = { x: 0, y: 0, inside: false };
    const touched = new Set<HTMLElement>();

    const dark = (el: HTMLElement) => {
      el.style.removeProperty("--bw-x");
      el.style.removeProperty("--bw-y");
    };
    const paint = (x: number, y: number, inside: boolean) => {
      last = { x, y, inside };
      const now = performance.now();
      if (now - readAt > TTL) {
        const was = new Map(tubes.map((t) => [t.el, t.lit]));
        tubes = Array.from(document.querySelectorAll<HTMLElement>(HUM_SELECTOR), (el) => ({
          el, box: el.getBoundingClientRect(), lit: was.get(el) ?? false,
        }));
        readAt = now;
      }
      for (const t of tubes) {
        const near = inside && withinHum(t.box, x, y);
        if (!near) {
          if (t.lit) { dark(t.el); t.lit = false; }
          continue;
        }
        t.lit = true;
        t.el.style.setProperty("--bw-x", `${(x - t.box.left).toFixed(1)}px`);
        t.el.style.setProperty("--bw-y", `${(y - t.box.top).toFixed(1)}px`);
        touched.add(t.el);
      }
      const p = pool.current;
      if (p) {
        p.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0)`;
        p.style.opacity = inside ? "1" : "0";
      }
    };

    const stop = roomPointer((p) => paint(p.x, p.y, p.inside), { ease: 0.22 });
    // A page scrolled under a still hand: the tubes have moved, the hand has not.
    let scrollFrame = 0;
    const scrolled = () => {
      readAt = -Infinity;
      if (!scrollFrame) scrollFrame = requestAnimationFrame(() => { scrollFrame = 0; paint(last.x, last.y, last.inside); });
    };
    window.addEventListener("scroll", scrolled, { capture: true, passive: true });
    // Tubes that arrive while the hand is still (a menu, a new card).
    let late = 0;
    const settle = () => {
      window.clearTimeout(late);
      late = window.setTimeout(() => { readAt = -Infinity; paint(last.x, last.y, last.inside); }, 260);
    };
    window.addEventListener("click", settle, { passive: true });
    return () => {
      stop();
      cancelAnimationFrame(scrollFrame);
      window.clearTimeout(late);
      window.removeEventListener("scroll", scrolled, { capture: true });
      window.removeEventListener("click", settle);
      for (const el of touched) dark(el);
    };
  }, []);

  return (
    <>
      {/* Behind the page: the klieg beams. */}
      <div className="cc-room bw-back" aria-hidden="true">
        <div className="bw-klieg" data-side="left" />
        <div className="bw-klieg" data-side="right" />
      </div>
      {/* Over it: the pool of sign-light, and rain on the glass. */}
      <div className="cc-room bw-room" data-over="" data-room={state ?? undefined} aria-hidden="true">
        <div className="bw-pool" ref={pool}><i /></div>
        <div className="bw-rain"><i /><i /></div>
      </div>
    </>
  );
};

export default BookwormRoom;
