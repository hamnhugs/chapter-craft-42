import { describe, it, expect } from "vitest";
import {
  BORDER,
  candleLight,
  FLAME,
  Flame,
  flakeGlint,
  GOLD,
  inkAge,
  leafFlakes,
  nibWidth,
  PAGE_LARGE,
  PAGE_SMALL,
  PEN,
  rinceau,
  Scribe,
  sunLight,
  type PageLayout,
} from "@/lib/sprite/fx/marginaliaFx";
import { FX_PAD, seeded } from "@/lib/sprite/wormFx";
import { VIEW_H, VIEW_W } from "@/lib/sprite/wormGeometry";

/**
 * Marginalia — Scriptorium's effect on the worm (lib/sprite/fx/marginaliaFx.ts).
 *
 * WHAT THIS PROTECTS. The effect has three clocks of its own — a flame that
 * rings, ink that dries, a border that grows — and each is a way to hold the
 * frame loop open for ever, which is the one thing an effect may not do (rule
 * 1 in wormFx.ts; WCAG 2.2.2 for the page). So most of this file is "it
 * stops", and the rest is that the signals mean what the header says they
 * mean: a louder voice writes a taller letter, the newest ink is the palest, a
 * candle nobody disturbs does not move.
 */

const DT = 1 / 60;
/** The worm's own motion budget: 4.8 s after the last event. */
const BUDGET_S = 4.8;

/** The lab's stand-in for speech. */
function speech(t: number): number {
  const phrase = t % 1.9 < 1.45 ? 1 : 0;
  const syl = Math.pow(Math.max(0, Math.sin(t * Math.PI * 4.5)), 1.6);
  const loud = 0.55 + 0.45 * Math.sin(t * 7.3 + 1) * Math.sin(t * 2.1);
  return phrase * syl * loud * 0.8;
}

function speak(s: Scribe, sec: number, voice: (t: number) => number = speech, budget = 1) {
  for (let t = 0; t < sec; t += DT) s.step({ dt: DT, mood: "speak", budget, voice: voice(t), think: 0 });
}
function rest(s: Scribe, sec: number, mood: "idle" | "think" | "oops" | "cheer" = "idle", budget = 1) {
  for (let t = 0; t < sec; t += DT) s.step({ dt: DT, mood, budget, voice: 0, think: mood === "think" ? 1 : 0 });
}

describe("the room's light", () => {
  it("throws a short shadow at noon and a long one toward evening", () => {
    const noon = sunLight(0.5, 1, 0);
    const evening = sunLight(0.95, Math.sin(Math.PI * 0.95), 1);
    const len = (l: { kx: number; ky: number }) => Math.hypot(l.kx, l.ky);
    expect(len(evening)).toBeGreaterThan(len(noon) * 1.8);
    expect(evening.warm).toBe(1);
    expect(noon.warm).toBe(0);
  });

  it("always throws the shadow into the page beside the worm, never into the clipped corner", () => {
    for (let s = 0; s <= 1; s += 0.05) {
      const l = sunLight(s, Math.sin(Math.PI * s), 0);
      expect(l.kx).toBeLessThan(0);
      expect(l.ky).toBeGreaterThan(0);
      // The head is ~100 units up: its shadow must still land on the canvas.
      expect(-l.kx * 100).toBeLessThan(FX_PAD.left + VIEW_W / 2);
    }
    const c = candleLight(0, 0);
    expect(c.kx).toBeLessThan(0);
    expect(c.ky).toBeGreaterThan(0);
  });

  it("opens the penumbra when the flame moves, and lengthens the shadow when it gutters", () => {
    expect(candleLight(0.6, 0).soft).toBeGreaterThan(candleLight(0, 0).soft);
    expect(candleLight(-0.6, 0).soft).toBeGreaterThan(candleLight(0, 0).soft);
    expect(-candleLight(0, 1).kx).toBeGreaterThan(-candleLight(0, 0).kx);
    expect(candleLight(0.5, 0).kx).not.toBe(candleLight(-0.5, 0).kx);
  });
});

describe("the flame", () => {
  it("stands still in still air", () => {
    const f = new Flame(seeded(1));
    for (let i = 0; i < 600; i++) f.step(DT);
    expect(f.disp).toBe(0);
    expect(f.moving()).toBe(false);
  });

  it("rings when kicked and comes to rest well inside the motion budget", () => {
    const f = new Flame(seeded(2));
    f.kick(1);
    expect(f.moving()).toBe(true);
    let peak = 0;
    let t = 0;
    while (f.moving() && t < 10) {
      f.step(DT);
      peak = Math.max(peak, Math.abs(f.disp));
      t += DT;
    }
    expect(peak).toBeGreaterThan(0.2);
    expect(t).toBeLessThan(BUDGET_S - 1);
  });

  it("rings at a candle's own frequency", () => {
    // No stirred air here: the oscillator alone.
    const f = new Flame(() => 0.5);
    f.kick(1);
    let crossings = 0;
    let last = 0;
    for (let i = 0; i < 60; i++) {
      f.step(DT);
      if (last !== 0 && Math.sign(f.x) !== Math.sign(last)) crossings++;
      last = f.x;
    }
    // Two crossings a cycle.
    expect(crossings / 2).toBeGreaterThan(FLAME.hz - 1.5);
    expect(crossings / 2).toBeLessThan(FLAME.hz + 1.5);
  });

  it("is kicked harder by a harder puff", () => {
    const peak = (s: number) => {
      const f = new Flame(() => 0.5);
      f.kick(s);
      let p = 0;
      for (let i = 0; i < 30; i++) {
        f.step(DT);
        p = Math.max(p, Math.abs(f.x));
      }
      return p;
    };
    expect(peak(1)).toBeGreaterThan(peak(0.3) * 2);
  });

  it("does not blow up on a late frame", () => {
    const f = new Flame(seeded(3));
    f.kick(2);
    for (let i = 0; i < 100; i++) f.step(0.1);
    expect(Number.isFinite(f.disp)).toBe(true);
    expect(Math.abs(f.x)).toBeLessThan(0.01);
  });

  it("gutters for sleep and reports settled once it is there", () => {
    const f = new Flame(seeded(4));
    f.step(DT, 1);
    expect(f.moving()).toBe(true);
    for (let i = 0; i < 60 * 3; i++) f.step(DT, 1);
    expect(f.low).toBe(1);
    expect(f.moving()).toBe(false);
  });

  it("stands still at once when told to", () => {
    const f = new Flame(seeded(5));
    f.kick(1.5);
    f.step(DT);
    f.still();
    expect(f.moving()).toBe(false);
    expect(f.disp).toBe(0);
  });
});

describe("gold leaf", () => {
  it("is dark off the specular angle and white on it", () => {
    expect(flakeGlint(0.2, 0.3, 0.5)).toBeCloseTo(1, 6);
    expect(flakeGlint(0, 0.05, 0)).toBeGreaterThan(0.7);
    expect(flakeGlint(0, 0.2, 0)).toBeLessThan(0.03);
    expect(flakeGlint(0, Math.PI, 0)).toBe(0);
  });

  it("lights only a few flakes of a bead at once, and different ones as the bead tilts", () => {
    const flakes = leafFlakes(seeded(41));
    expect(flakes).toHaveLength(GOLD.flakes);
    const lit = (tilt: number) => flakes.map((f, i) => (flakeGlint(f.facet, tilt, 0) > 0.3 ? i : -1)).filter((i) => i >= 0);
    const seen = new Set<number>();
    for (let tilt = -GOLD.spread; tilt <= GOLD.spread; tilt += 0.02) {
      const now = lit(tilt);
      expect(now.length).toBeLessThanOrEqual(GOLD.flakes / 2);
      for (const i of now) seen.add(i);
    }
    // Tilting through the whole range, every flake has had its moment.
    expect(seen.size).toBe(GOLD.flakes);
    // And full voice tips a bead far enough to change which ones are lit.
    expect(lit(0).join()).not.toBe(lit(GOLD.swell).join());
  });

  it("lays the same flakes for the same seed", () => {
    expect(leafFlakes(seeded(9))).toEqual(leafFlakes(seeded(9)));
  });
});

describe("the pen", () => {
  it("keeps the broad-nib rule: a hairline along the nib's edge, the full nib across it", () => {
    expect(nibWidth(PEN.angle, 2)).toBeCloseTo(PEN.hair, 6);
    expect(nibWidth(PEN.angle + Math.PI / 2, 2)).toBeCloseTo(2 + PEN.hair, 6);
    expect(nibWidth(PEN.angle + Math.PI / 2, 2, 0.5)).toBeCloseTo(1 + PEN.hair, 6);
  });

  it("dries from pale to black and stays black", () => {
    expect(inkAge(0)).toBe(0);
    expect(inkAge(PEN.dry / 2)).toBeGreaterThan(0.2);
    expect(inkAge(PEN.dry / 2)).toBeLessThan(0.8);
    expect(inkAge(PEN.dry)).toBe(1);
    expect(inkAge(PEN.dry * 5)).toBe(1);
  });
});

describe.each<[string, PageLayout]>([
  ["large", PAGE_LARGE],
  ["small", PAGE_SMALL],
])("the scribe (%s page)", (_name, page) => {
  const make = (seed = 7) => new Scribe(seeded(seed), page);

  it("writes while the worm speaks, and nothing while it is silent", () => {
    const s = make();
    speak(s, 2, () => 0);
    expect(s.count()).toBe(0);
    speak(s, 2);
    expect(s.count()).toBeGreaterThan(40);
  });

  it("writes a taller letter for a louder voice", () => {
    const top = (level: number) => {
      const s = make();
      speak(s, 1.2, () => level);
      let y = Infinity;
      for (const p of s.lines[0].pts) y = Math.min(y, p.y);
      return s.lineY(0) - y;
    };
    const quiet = top(0.14);
    const loud = top(0.7);
    expect(quiet).toBeGreaterThan(page.height * 0.2);
    expect(loud).toBeGreaterThan(quiet * 1.6);
    expect(loud).toBeLessThanOrEqual(page.height + 1);
  });

  it("lifts the pen at a pause and leaves a word space", () => {
    const s = make();
    // Two words with a half-second pause between them.
    speak(s, 2, (t) => (t < 0.7 || t > 1.2 ? 0.5 : 0));
    const pts = s.lines[0].pts;
    const starts = pts.map((p, i) => (p.up ? i : -1)).filter((i) => i >= 0);
    expect(starts).toHaveLength(2);
    const gap = pts[starts[1]].x - pts[starts[1] - 1].x;
    expect(gap).toBeGreaterThan(PEN.gap * 0.6);
  });

  it("joins syllables inside a word instead of lifting", () => {
    const s = make();
    // Gaps of a ninth of a second: shorter than PEN.lift.
    speak(s, 1.5, (t) => (t % 0.33 < 0.22 ? 0.5 : 0));
    expect(s.lines[0].pts.filter((p) => p.up)).toHaveLength(1);
  });

  it("keeps the newest ink the palest", () => {
    const s = make();
    speak(s, 2.5);
    const pts = s.lines[0].pts;
    const first = inkAge(s.now - pts[0].t);
    const last = inkAge(s.now - pts[pts.length - 1].t);
    expect(last).toBeLessThan(0.2);
    expect(first).toBeGreaterThan(last + 0.3);
  });

  it("stays on the ruled block", () => {
    const s = make();
    speak(s, 40);
    for (let i = 0; i < s.lines.length; i++) {
      for (const p of [...s.lines[i].pts, ...s.lines[i].ghost]) {
        expect(p.x).toBeGreaterThan(page.left - 4);
        expect(p.x).toBeLessThan(page.right + 4);
        expect(p.y).toBeLessThanOrEqual(s.lineY(i) + 1);
        expect(p.y).toBeGreaterThan(s.lineY(i) - page.height - 2);
        expect(p.y).toBeLessThan(VIEW_H);
      }
    }
  });

  it("stays capped under speech that never stops", () => {
    const s = make();
    let most = 0;
    for (let k = 0; k < 120; k++) {
      speak(s, 1, () => 0.9);
      s.clause();
      most = Math.max(most, s.count());
      for (const l of s.lines) {
        expect(l.pts.length).toBeLessThanOrEqual(PEN.maxLine);
        expect(l.ghost.length).toBeLessThanOrEqual(PEN.maxLine);
      }
      expect(s.marks.length).toBeLessThanOrEqual(PEN.maxMarks);
    }
    expect(most).toBeLessThanOrEqual(PEN.maxLine * page.lines);
    // It went round the block: lines were scraped and written over.
    expect(s.lines.some((l) => l.ghost.length > 0)).toBe(true);
  });

  it("settles inside the motion budget once the speech ends, with the page left written", () => {
    const s = make();
    speak(s, 3);
    expect(s.moving()).toBe(true);
    let t = 0;
    while (s.moving() && t < 20) {
      rest(s, DT);
      t += DT;
    }
    expect(t).toBeLessThan(BUDGET_S);
    expect(s.count()).toBeGreaterThan(40);
    // Dry: every point is as black as it will get.
    for (const p of s.lines[0].pts) expect(inkAge(s.now - p.t)).toBe(1);
  });

  it("is finished at once when the budget is spent", () => {
    const s = make();
    speak(s, 2);
    rest(s, 0.3);
    speak(s, 0.2); // scraping has begun
    expect(s.moving()).toBe(true);
    s.step({ dt: DT, mood: "idle", budget: 0, voice: 0, think: 0 });
    expect(s.moving()).toBe(false);
    for (const l of s.lines) if (l.ghost.length) expect(l.ghostA).toBe(PEN.ghost);
  });

  it("does nothing at all with no budget (reduced motion)", () => {
    const s = make();
    speak(s, 3, speech, 0);
    rest(s, 1, "think", 0);
    rest(s, 1, "oops", 0);
    rest(s, 1, "cheer", 0);
    expect(s.count()).toBe(0);
    expect(s.marks).toHaveLength(0);
    expect(s.ruling).toBe(0);
    expect(s.border).toBe(-1);
    expect(s.moving()).toBe(false);
  });

  it("scrapes the old line when a new speech begins, and keeps its ghost", () => {
    const s = make();
    speak(s, 2.5);
    const old = s.lines[0].pts;
    rest(s, 1);
    speak(s, 0.3);
    expect(s.lines[0].ghost).toBe(old);
    expect(s.lines[0].ghostA).toBeGreaterThan(PEN.ghost);
    expect(s.lines[0].patch).not.toBeNull();
    rest(s, PEN.scrape + 0.1);
    expect(s.lines[0].ghostA).toBe(PEN.ghost);
    expect(s.lines[0].patch!.a).toBe(1);
  });

  it("opens the first speech, and the first after a new topic, with a capitulum", () => {
    const s = make();
    speak(s, 1);
    expect(s.marks.filter((m) => m.kind === "capitulum")).toHaveLength(1);
    rest(s, 0.5);
    speak(s, 1);
    expect(s.marks.filter((m) => m.kind === "capitulum")).toHaveLength(0);
    rest(s, 0.5);
    s.topic();
    speak(s, 1);
    expect(s.marks.filter((m) => m.kind === "capitulum")).toHaveLength(1);
  });

  it("drops a punctus at a clause, only while speaking", () => {
    const s = make();
    s.clause();
    expect(s.marks).toHaveLength(0);
    speak(s, 1);
    s.clause();
    expect(s.marks.filter((m) => m.kind === "punctus")).toHaveLength(1);
  });

  it("expuncts the last word on a mistake, and only blots when there is no word", () => {
    const blank = make();
    rest(blank, 0.2);
    rest(blank, 0.1, "oops");
    expect(blank.marks.map((m) => m.kind)).toEqual(["blot"]);

    const s = make();
    speak(s, 1.4);
    rest(s, 0.1, "oops");
    const dots = s.marks.filter((m) => m.kind === "dot");
    expect(dots.length).toBeGreaterThanOrEqual(3);
    expect(s.marks.filter((m) => m.kind === "blot")).toHaveLength(1);
    // Under the line, and one after another.
    for (const d of dots) expect(d.y).toBeGreaterThan(s.lineY(0));
    expect(dots[dots.length - 1].t).toBeGreaterThan(dots[0].t);
    let t = 0;
    while (s.moving() && t < 20) {
      rest(s, DT, "oops");
      t += DT;
    }
    expect(t).toBeLessThan(BUDGET_S);
  });

  it("rules the page while thinking, and stops when the thought does", () => {
    const s = make();
    rest(s, 1, "think");
    const part = s.ruling;
    expect(part).toBeGreaterThan(0.2);
    expect(part).toBeLessThan(1);
    rest(s, 1, "idle");
    expect(s.ruling).toBe(part);
    rest(s, 5, "think");
    expect(s.ruling).toBe(1);
    expect(s.moving()).toBe(false);
  });

  it("grows a border on a cheer and takes it off at the next topic", () => {
    const s = make();
    rest(s, 0.2);
    rest(s, BORDER.grow / 2, "cheer");
    expect(s.border).toBeGreaterThan(0.3);
    expect(s.border).toBeLessThan(1);
    expect(s.moving()).toBe(true);
    rest(s, BORDER.grow, "cheer");
    expect(s.border).toBe(1);
    expect(s.moving()).toBe(false);
    s.topic();
    expect(s.moving()).toBe(true);
    rest(s, BORDER.fade + 0.1);
    expect(s.border).toBe(-1);
    expect(s.moving()).toBe(false);
  });

  it("replays exactly from a seed", () => {
    const run = () => {
      const s = make(21);
      speak(s, 4);
      rest(s, 0.2, "oops");
      return JSON.stringify([s.lines.map((l) => l.pts), s.marks]);
    };
    expect(run()).toBe(run());
  });

  it("can pin a finished page for a still", () => {
    const s = make();
    s.rehearse(8);
    expect(s.count()).toBeGreaterThan(100);
    expect(s.ruling).toBe(1);
    expect(s.moving()).toBe(false);
  });
});

describe("the border", () => {
  it.each<[string, PageLayout]>([
    ["large", PAGE_LARGE],
    ["small", PAGE_SMALL],
  ])("stays on the canvas and is ordered along its stem (%s)", (_n, page) => {
    const v = rinceau(seeded(5), page);
    expect(v.u[0]).toBe(0);
    expect(v.u[v.u.length - 1]).toBeCloseTo(1, 9);
    for (let i = 1; i < v.u.length; i++) expect(v.u[i]).toBeGreaterThan(v.u[i - 1]);
    for (const p of [...v.pts, ...v.sprigs]) {
      expect(p.x).toBeGreaterThan(-FX_PAD.left + 2);
      expect(p.x).toBeLessThan(VIEW_W);
      expect(p.y).toBeLessThan(VIEW_H - 1.5);
      expect(p.y).toBeGreaterThan(-FX_PAD.top);
    }
    expect(v.sprigs.length).toBeGreaterThan(8);
    expect(v.sprigs.length).toBeLessThan(40);
  });

  it("is the same border for the same seed", () => {
    expect(rinceau(seeded(5))).toEqual(rinceau(seeded(5)));
  });
});
