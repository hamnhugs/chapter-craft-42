// Books leaving a bookcase and coming to rest in the open shelf, and back.
//
// Each book is one real box: its card is the front cover, and for the trip a
// copy of its spine is hinged to the card's left edge. Edge-on to you it is
// the spine on the plank; turned, it is the card in the grid. Nothing is
// swapped halfway.
//
// The browser's own View Transitions were not used: they animate pictures of
// the page, which cannot be pressed or turned round halfway. These are plain
// animations of the real cards, so a card can be tapped as it lands and
// closing mid-flight simply runs the same flight backwards.

import { springEasing } from "@/lib/shelfLayout";

/** Where a book stands on the bookcase, in window pixels. */
export interface Seat { left: number; right: number; top: number; h: number; face: boolean; el: HTMLElement }
export interface Flyer { el: HTMLElement; seat: Seat | null; from?: DOMRect }

const OPEN_MS = 620, CLOSE_MS = 430, STAGGER_MS = 20, STAGGER_MAX_MS = 200;
const LEAVE = "cubic-bezier(0.3, 0, 0.5, 1)";

const springs = typeof CSS !== "undefined" && CSS.supports?.("transition-timing-function", "linear(0, 1)");
const SETTLE = springs ? springEasing(0.76) : "cubic-bezier(0.22, 1.2, 0.36, 1)";

export const canFly = () =>
  typeof window !== "undefined" && typeof Element.prototype.animate === "function"
  && !window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

/** Read every book's place on a bookcase. */
export function seatsOf(cabinet: Element): Map<string, Seat> {
  const seats = new Map<string, Seat>();
  for (const el of Array.from(cabinet.querySelectorAll<HTMLElement>("[data-seat]"))) {
    const r = el.getBoundingClientRect();
    if (!r.width) continue;
    // A leaning book's outline is wider than the book: work from its middle.
    const cx = r.left + r.width / 2, cy = r.top + r.height / 2, w = el.offsetWidth, h = el.offsetHeight;
    const face = el.dataset.seat === "face";
    seats.set(el.dataset.bookId!, { left: cx - w / 2, right: cx + w / 2, top: cy - h / 2, h, face, el });
  }
  return seats;
}

const pose = (home: DOMRect, x: number, cy: number, scale: number, turn: number) =>
  `translate(${(x - home.left).toFixed(2)}px, ${(cy - home.top - home.height / 2).toFixed(2)}px) perspective(1100px) scale(${scale.toFixed(4)}) rotateY(${turn}deg)`;
const REST = "translate(0px, 0px) perspective(1100px) scale(1) rotateY(0deg)";

export interface FlightPlan {
  /** true: off the bookcase. false: back onto it. */
  opening: boolean;
  flyers: Flyer[];
  /** The gallery behind, which the view pushes into, and its bookcase. */
  scene: HTMLElement;
  cabinet: DOMRect;
  /** The open shelf's title, and the bookcase's coloured mark it grows from. */
  title: { el: HTMLElement; from: DOMRect; plaque: HTMLElement | null } | null;
  /** Everything of the open shelf that fades rather than flies. */
  fade: HTMLElement[];
  onEnd: (open: boolean) => void;
}

export class Flight {
  private anims: Animation[] = [];
  private master: Animation;
  private copies: HTMLElement[] = [];
  private flown: HTMLElement[] = [];
  private emptied: HTMLElement[] = [];
  private over = false;
  private total: number;
  /** Which way it is going now. */
  opening: boolean;

  constructor(private plan: FlightPlan) {
    this.opening = plan.opening;
    const { opening, flyers, scene, cabinet } = plan;
    const ms = opening ? OPEN_MS : CLOSE_MS;
    const mid = { x: cabinet.left + cabinet.width / 2, y: cabinet.top + cabinet.height / 2 };
    const winH = window.innerHeight;
    // Read everything, then write: no layout in between.
    const homes = flyers.map((f) => f.el.getBoundingClientRect());
    const sceneBox = scene.getBoundingClientRect();
    const titleBox = plan.title?.el.getBoundingClientRect();
    const markBox = plan.title?.el.querySelector(".cc-case-mark")?.getBoundingClientRect();
    const gap = opening ? STAGGER_MS : STAGGER_MS / 2;
    this.total = ms + Math.min(Math.max(0, flyers.length - 1) * gap, STAGGER_MAX_MS);
    let n = 0;

    flyers.forEach((f, i) => {
      const home = homes[i], now = f.from ?? home;
      const seen = now.bottom > -40 && now.top < winH + 40;
      if (!home.width || !seen) { if (!opening) this.play(f.el, [{ opacity: 1 }, { opacity: 0 }], { duration: 120 }); return; }
      const delay = Math.min(n++ * gap, STAGGER_MAX_MS);
      const here = f.from ? pose(home, now.left, now.top + now.height / 2, now.width / home.width, 0) : REST;
      f.el.dataset.flying = "";
      this.flown.push(f.el);
      let away: Keyframe, lift: Keyframe;
      if (f.seat) {
        const s = f.seat;
        const scale = s.face ? (s.right - s.left) / home.width : s.h / home.height;
        const x = s.face ? s.left : s.right;
        const cy = s.top + (home.height * scale) / 2;
        const turn = s.face ? 0 : 90;
        away = { transform: pose(home, x, cy, scale, turn) };
        // First up and out of its place, as a hand would take it.
        lift = { transform: pose(home, x, cy - s.h * 0.2, scale * 1.06, turn * 0.82) };
        if (!s.face) this.hinge(f.el, s.el, scale);
        // Its place on the plank is empty while it is out.
        s.el.style.visibility = "hidden";
        this.emptied.push(s.el);
      } else {
        // No room for this one on the bookcase: it comes from behind the rest.
        away = { transform: pose(home, mid.x - home.width * 0.15, mid.y, 0.3, 0), opacity: 0 };
        lift = { transform: pose(home, mid.x - home.width * 0.2, mid.y - 12, 0.4, 0), opacity: 0.6 };
      }
      const frames: Keyframe[] = opening
        ? [{ ...away, easing: "ease-out" }, { ...lift, offset: 0.15, easing: SETTLE }, { transform: REST, opacity: 1 }]
        : [{ transform: here, opacity: 1, easing: LEAVE }, { ...lift, offset: 0.8, easing: "ease-in" }, away];
      this.play(f.el, frames, { duration: ms, delay });
    });

    // The camera: into the bookcase as the books come out of it.
    const origin = `${(mid.x - sceneBox.left).toFixed(1)}px ${(mid.y - sceneBox.top).toFixed(1)}px`;
    scene.style.transformOrigin = origin;
    const wide = { transform: "scale(1)", opacity: 1 }, close = { transform: "scale(1.3)", opacity: 0 };
    this.play(scene, opening ? [wide, close] : [close, wide], { duration: ms * (opening ? 0.6 : 0.9), easing: opening ? "cubic-bezier(0.4, 0, 0.7, 0.4)" : "cubic-bezier(0.2, 0.7, 0.3, 1)" });

    if (plan.title && titleBox?.width && markBox?.height) {
      // The two marks are laid exactly over each other; the name follows.
      const { el, from } = plan.title, k = from.height / markBox.height;
      const x = from.left - titleBox.left - k * (markBox.left - titleBox.left), y = from.top - titleBox.top - k * (markBox.top - titleBox.top);
      if (plan.title.plaque) { plan.title.plaque.style.visibility = "hidden"; this.emptied.push(plan.title.plaque); }
      const small = { transform: `translate(${x}px, ${y}px) scale(${k})` };
      el.style.transformOrigin = "0 0";
      this.play(el, opening ? [small, { transform: "none" }] : [{ transform: "none" }, small], { duration: ms * 0.8, easing: opening ? SETTLE : LEAVE });
    }
    for (const el of plan.fade) this.play(el, opening ? [{ opacity: 0 }, { opacity: 0, offset: 0.35 }, { opacity: 1 }] : [{ opacity: 1 }, { opacity: 0 }], { duration: opening ? ms * 0.8 : 130 });

    // One clock for the whole trip; the rest follow it both ways.
    this.master = scene.animate([{ outlineColor: "transparent" }, { outlineColor: "transparent" }], { duration: this.total });
    this.master.onfinish = () => this.end();
  }

  /** Every part lasts as long as the whole trip (the rest is waiting), so
   *  turning round keeps them in step. */
  private play(el: HTMLElement, frames: Keyframe[], opts: { duration: number; delay?: number; easing?: string }) {
    const endDelay = Math.max(0, this.total - opts.duration - (opts.delay ?? 0));
    this.anims.push(el.animate(frames, { fill: "both", endDelay, ...opts }));
  }

  /** Hinge a copy of the spine to the card's left edge, folded back. */
  private hinge(card: HTMLElement, spine: HTMLElement, scale: number) {
    const copy = spine.cloneNode(true) as HTMLElement;
    const w = spine.offsetWidth, h = spine.offsetHeight;
    copy.removeAttribute("data-seat");
    copy.setAttribute("data-hinge", "");
    copy.setAttribute("aria-hidden", "true");
    // Drawn at its own size and scaled up, so its lettering matches exactly.
    copy.style.cssText += `;width:${w}px;height:${h}px;left:${-w}px;transform:scale(${1 / scale}) rotateY(-90deg);visibility:visible`;
    card.appendChild(copy);
    this.copies.push(copy);
  }

  /** Turn round, from wherever everything is right now. */
  reverse() {
    if (this.over) return;
    this.opening = !this.opening;
    for (const a of [...this.anims, this.master]) a.reverse();
  }

  private end() {
    if (this.over) return;
    this.cancel();
    this.plan.onEnd(this.opening);
  }

  /** Stop and leave no trace. */
  cancel() {
    if (this.over) return;
    this.over = true;
    this.master.onfinish = null;
    for (const a of [...this.anims, this.master]) a.cancel();
    for (const c of this.copies) c.remove();
    for (const el of this.emptied) el.style.visibility = "";
    for (const el of this.flown) delete el.dataset.flying;
    this.plan.scene.style.transformOrigin = "";
  }
}
