import { describe, expect, it } from "vitest";
import {
  FLOOR_Y,
  HEAD,
  MERCURY,
  NeonSim,
  RAIN,
  RIM,
  SIGN,
  SPARK_MAX,
  STRIKE_OVERSHOOT,
  STRIKE_SETTLE,
  TUBE_N,
  makeStrike,
  rippleAlpha,
  rippleRadius,
  strikeLevel,
  type NeonInput,
} from "@/lib/sprite/fx/neonFx";
import { seeded } from "@/lib/sprite/wormFx";
import type { Mood } from "@/lib/sprite/wormAnimator";

/** Bookworm Studio's worm: a neon sign whose voice is its current (docs/worm-effects). */
const DT = 1 / 60;
const quiet = (over: Partial<NeonInput> = {}): NeonInput => ({
  dt: DT,
  mood: "idle",
  budget: 1,
  reduced: false,
  drive: [0, 0, 0, 0, 0, 0, 0],
  voice: 0,
  raining: false,
  ...over,
});
const run = (s: NeonSim, sec: number, over: Partial<NeonInput> | ((t: number) => Partial<NeonInput>) = {}) => {
  const n = Math.round(sec / DT);
  for (let i = 0; i < n; i++) s.step(quiet(typeof over === "function" ? over(i * DT) : over));
};
/** A sign that struck long ago and is simply on. */
const lit = (seed = 1, mood: Mood = "idle") => {
  const s = new NeonSim(seeded(seed));
  run(s, 5, { mood });
  return s;
};
const tips = [{ x: 50, y: 30 }, { x: 70, y: 30 }];

describe("neon worm: striking", () => {
  it("a strike is 2-5 flashes of 30-100 ms with the gaps shrinking by 0.6", () => {
    for (let seed = 1; seed < 60; seed++) {
      const e = makeStrike(seeded(seed));
      // [on, off, on, off, …, on]: the failed flashes, then the one that holds.
      expect(e.length % 2).toBe(1);
      const flashes = (e.length + 1) / 2;
      expect(flashes).toBeGreaterThanOrEqual(2);
      expect(flashes).toBeLessThanOrEqual(5);
      const gaps: number[] = [];
      for (let i = 0; i + 1 < e.length; i += 2) {
        const on = e[i + 1] - e[i];
        expect(on).toBeGreaterThanOrEqual(0.03 - 1e-9);
        expect(on).toBeLessThanOrEqual(0.1 + 1e-9);
        gaps.push(e[i + 2] - e[i + 1]);
      }
      for (let i = 1; i < gaps.length; i++) expect(gaps[i] / gaps[i - 1]).toBeCloseTo(0.6, 6);
      expect(e[e.length - 1]).toBeLessThan(0.75);
    }
  });

  it("it is dark in the gaps, overshoots when it catches, and settles", () => {
    const e = makeStrike(seeded(4));
    expect(strikeLevel(e, -0.1)).toBe(0);
    expect(strikeLevel(e, (e[0] + e[1]) / 2)).toBeGreaterThan(0.5);
    expect(strikeLevel(e, (e[1] + e[2]) / 2)).toBe(0);
    const caught = e[e.length - 1];
    expect(strikeLevel(e, caught)).toBeCloseTo(STRIKE_OVERSHOOT, 6);
    expect(strikeLevel(e, caught + STRIKE_SETTLE)).toBeLessThan(1.01);
    expect(strikeLevel(e, caught + STRIKE_SETTLE)).toBeGreaterThanOrEqual(1);
  });

  it("strikes on mount from the head electrode down, bead by bead", () => {
    const s = new NeonSim(seeded(3));
    const firstLit: number[] = Array(TUBE_N).fill(-1);
    for (let i = 0; i < 180; i++) {
      s.step(quiet());
      for (let j = 0; j < TUBE_N; j++) if (firstLit[j] < 0 && s.tubes[j].level > 0.2) firstLit[j] = i;
    }
    expect(firstLit[HEAD]).toBeGreaterThanOrEqual(0);
    for (let j = HEAD; j > 0; j--) expect(firstLit[j - 1]).toBeGreaterThan(firstLit[j]);
  });

  it("the sign never flashes as a whole: at most 3 swings of its total light in any second", () => {
    // A flash is the total light falling and coming back by a tenth of its
    // full swing or more (WCAG 2.3.1 counts a pair of opposing changes of 10%).
    const swing = SIGN.rest.idle * 0.1;
    for (let seed = 1; seed < 60; seed++) {
      const s = new NeonSim(seeded(seed));
      const flashes: number[] = [];
      let hi = 0;
      let lo = Infinity;
      let fell = false;
      for (let i = 0; i < 300; i++) {
        s.step(quiet());
        const m = s.mean();
        if (!fell) {
          hi = Math.max(hi, m);
          if (m < hi - swing) {
            fell = true;
            lo = m;
          }
        } else {
          lo = Math.min(lo, m);
          if (m > lo + swing) {
            flashes.push(i * DT);
            fell = false;
            hi = m;
          }
        }
      }
      for (const t of flashes) expect(flashes.filter((v) => v >= t && v < t + 1).length, `seed ${seed}`).toBeLessThanOrEqual(3);
    }
  });

  it("mercury arrives cold and warms; a neon rim is never cold", () => {
    expect(MERCURY[RIM.glass]).toBe(true);
    expect(MERCURY[RIM.right]).toBe(true);
    expect(MERCURY[RIM.left]).toBe(false);
    expect(MERCURY[RIM.tip]).toBe(false);
    const s = new NeonSim(seeded(2));
    run(s, 1.4);
    const early = s.tubes[HEAD].warm;
    expect(early).toBeGreaterThan(0);
    expect(early).toBeLessThan(1);
    // Cold, it gives less light than it will.
    const cold = s.tubes[HEAD].level;
    run(s, SIGN.warm + 1);
    expect(s.tubes[HEAD].warm).toBe(1);
    expect(s.tubes[HEAD].level).toBeGreaterThan(cold);
    expect(s.tubes[HEAD].level).toBeCloseTo(SIGN.rest.idle, 5);
  });

  it("asleep the transformer is off: an ember; waking strikes again", () => {
    const s = lit();
    run(s, 1, { mood: "sleep" });
    for (const tube of s.tubes) {
      expect(tube.lit).toBe(false);
      expect(tube.level).toBe(SIGN.ember);
    }
    expect(s.moving()).toBe(false);
    s.step(quiet());
    expect(s.tubes.every((t) => t.edges !== null)).toBe(true);
    expect(s.moving()).toBe(true);
  });

  it("mounted asleep it does not strike", () => {
    const s = new NeonSim(seeded(1));
    run(s, 0.5, { mood: "sleep" });
    expect(s.tubes.every((t) => !t.lit && t.edges === null)).toBe(true);
    expect(s.moving()).toBe(false);
  });
});

describe("neon worm: the voice is the current", () => {
  it("a bead's light is its resting level plus its swell", () => {
    const s = lit(1, "speak");
    const drive = [0, 0, 0, 0.5, 0, 0, 0];
    run(s, 0.05, { mood: "speak", drive, voice: 0.5 });
    expect(s.tubes[3].level).toBeGreaterThan(s.tubes[2].level + 0.4);
    expect(s.tubes[2].level).toBeCloseTo(SIGN.rest.speak, 2);
  });

  it("louder is brighter", () => {
    const at = (v: number) => {
      const s = lit(1, "speak");
      run(s, 0.3, { mood: "speak", drive: [v, v, v, v, v, v, v], voice: v });
      return s.mean();
    };
    expect(at(0.8)).toBeGreaterThan(at(0.3));
    expect(at(0.3)).toBeGreaterThan(at(0));
  });

  it("a syllable fed down the delay line peaks at the head first and the tail last", () => {
    const s = lit(1, "speak");
    // The animator's own delays, tail to neck, and the head undelayed.
    const delay = [0.32, 0.265, 0.21, 0.155, 0.1, 0.045, 0];
    const peakAt: number[] = Array(TUBE_N).fill(0);
    const peak: number[] = Array(TUBE_N).fill(0);
    const syllable = (t: number) => Math.max(0, Math.sin((Math.PI * t) / 0.18)) * (t > 0 && t < 0.18 ? 1 : 0);
    for (let i = 0; i < 60; i++) {
      const t = i * DT;
      s.step(quiet({ mood: "speak", drive: delay.map((d) => syllable(t - d)), voice: syllable(t) }));
      for (let j = 0; j < TUBE_N; j++) {
        if (s.tubes[j].level > peak[j]) {
          peak[j] = s.tubes[j].level;
          peakAt[j] = t;
        }
      }
    }
    for (let j = HEAD; j > 0; j--) expect(peakAt[j - 1]).toBeGreaterThan(peakAt[j]);
  });

  it("the bloom follows the current, but lags it (large areas swing gently)", () => {
    const s = lit(1, "speak");
    s.step(quiet({ mood: "speak", drive: [1, 1, 1, 1, 1, 1, 1], voice: 1 }));
    const tube = s.tubes[HEAD];
    expect(tube.level).toBeGreaterThan(1.2);
    expect(tube.glow).toBeLessThan(lerpHalf(SIGN.rest.speak, tube.level));
    run(s, 0.6, { mood: "speak", drive: [1, 1, 1, 1, 1, 1, 1], voice: 1 });
    expect(tube.glow).toBeCloseTo(tube.level, 2);
  });

  it("when the voice trails off the tail gutters first, and the head never does", () => {
    const s = lit(5, "speak");
    const full = [0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5];
    run(s, 1.2, { mood: "speak", drive: full, voice: 0.8 });
    expect(s.starved).toBe(0);
    const low = Array(TUBE_N).fill(SIGN.rest.speak);
    let sawStarved = 0;
    for (let i = 0; i < 70; i++) {
      s.step(quiet({ mood: "speak", voice: 0 }));
      sawStarved = Math.max(sawStarved, s.starved);
      for (let j = 0; j < TUBE_N; j++) low[j] = Math.min(low[j], s.tubes[j].level);
    }
    expect(sawStarved).toBeGreaterThan(0.5);
    expect(low[0]).toBeLessThan(SIGN.rest.speak * 0.5);
    expect(low[0]).toBeLessThan(low[3]);
    expect(low[HEAD]).toBeCloseTo(SIGN.rest.speak, 2);
    expect(low[5]).toBeCloseTo(SIGN.rest.speak, 2);
    // And it comes back: the string is fed again once the current steadies.
    run(s, 2, { mood: "speak", voice: 0 });
    expect(s.starved).toBe(0);
    expect(s.tubes[0].level).toBeCloseTo(SIGN.rest.speak, 2);
  });
});

const lerpHalf = (a: number, b: number) => a + (b - a) * 0.5;

describe("neon worm: moods", () => {
  it("oops: one bead fails — it flickers and blackens while the rest hold steady", () => {
    const s = lit(7);
    run(s, 0.4, { mood: "oops" });
    const bad = s.bad;
    expect(bad).toBeGreaterThanOrEqual(1);
    expect(bad).toBeLessThanOrEqual(4);
    let lo = 9;
    let hi = 0;
    const other = (bad + 1) % 6;
    let otherLo = 9;
    let otherHi = 0;
    for (let i = 0; i < 180; i++) {
      s.step(quiet({ mood: "oops" }));
      lo = Math.min(lo, s.tubes[bad].level);
      hi = Math.max(hi, s.tubes[bad].level);
      otherLo = Math.min(otherLo, s.tubes[other].level);
      otherHi = Math.max(otherHi, s.tubes[other].level);
    }
    expect(lo).toBeLessThan(0.15);
    expect(hi).toBeGreaterThan(0.3);
    expect(otherHi - otherLo).toBeLessThan(0.01);
    expect(s.tubes[bad].black).toBe(1);
    // The mood passes: it strikes again, and the soot clears.
    s.step(quiet());
    expect(s.bad).toBe(-1);
    expect(s.tubes[bad].edges).not.toBeNull();
    run(s, 5);
    expect(s.tubes[bad].black).toBe(0);
    expect(s.tubes[bad].level).toBeCloseTo(SIGN.rest.idle, 5);
    expect(s.moving()).toBe(false);
  });

  it("a failing bead holds still, dark, once the motion budget is spent", () => {
    const s = lit(7);
    run(s, 1, { mood: "oops" });
    run(s, 0.2, { mood: "oops", budget: 0 });
    expect(s.moving()).toBe(false);
    const before = s.tubes.map((t) => t.level);
    run(s, 1, { mood: "oops", budget: 0 });
    expect(s.tubes.map((t) => t.level)).toEqual(before);
    expect(s.tubes[s.bad].level).toBeLessThan(0.15);
  });

  it("thinking dims the sign so the chase can be seen", () => {
    expect(SIGN.rest.think).toBeLessThan(SIGN.rest.idle * 0.7);
    const s = lit(1, "think");
    run(s, 0.1, { mood: "think", drive: [0, 0.6, 0, 0, 0, 0, 0] });
    expect(s.tubes[1].level).toBeGreaterThan(s.tubes[4].level * 2);
  });

  it("cheer over-volts the sign and chases it; the chase dies with the budget", () => {
    const s = lit(1);
    run(s, 0.8, { mood: "cheer" });
    expect(s.mean()).toBeGreaterThan(SIGN.rest.idle * 1.4);
    const seen = new Set<number>();
    for (let i = 0; i < 60; i++) {
      s.step(quiet({ mood: "cheer" }));
      let top = 0;
      for (let j = 1; j < TUBE_N; j++) if (s.tubes[j].level > s.tubes[top].level) top = j;
      seen.add(top);
    }
    // The brightest tube moves along the body.
    expect(seen.size).toBeGreaterThanOrEqual(5);
    run(s, 0.5, { mood: "cheer", budget: 0 });
    expect(s.moving()).toBe(false);
    for (const tube of s.tubes) expect(tube.level).toBeCloseTo(SIGN.rest.cheer, 5);
  });

  it("a pet surges the sign, arcs and sparks — and cannot surge more than 2.5 times a second", () => {
    const s = lit(1);
    const rest = s.mean();
    s.pet(tips);
    s.step(quiet());
    expect(s.mean()).toBeGreaterThan(rest + 0.3);
    expect(s.arc).toBeGreaterThanOrEqual(0);
    expect(s.sparks.length).toBeGreaterThan(0);
    run(s, 0.2);
    const falling = s.surge;
    s.pet(tips);
    expect(s.surge).toBe(falling);
    run(s, SIGN.surgeGap);
    s.pet(tips);
    expect(s.surge).toBe(1);
    run(s, 3);
    expect(s.moving()).toBe(false);
    expect(s.mean()).toBeCloseTo(rest, 5);
  });

  it("a glint stands a spark on the feelers, briefly", () => {
    const s = lit(1);
    s.glint(tips);
    expect(s.flare).toBe(1);
    expect(s.sparks.length).toBeGreaterThan(0);
    run(s, 2);
    expect(s.flare).toBe(0);
    expect(s.moving()).toBe(false);
  });
});

describe("neon worm: the street", () => {
  it("rain falls only while it is raining and the budget is alive", () => {
    const dry = lit(1);
    run(dry, 1);
    expect(dry.drops).toHaveLength(0);
    const wet = lit(1);
    run(wet, 1, { raining: true });
    expect(wet.drops.length).toBeGreaterThan(20);
    expect(wet.ripples.length).toBeGreaterThan(0);
    wet.step(quiet({ raining: true, budget: 0 }));
    expect(wet.drops).toHaveLength(0);
    expect(wet.ripples).toHaveLength(0);
    expect(wet.moving()).toBe(false);
  });

  it("less budget, less rain", () => {
    const count = (budget: number) => {
      const s = lit(1);
      let made = 0;
      for (let i = 0; i < 120; i++) {
        const before = s.drops.length;
        s.step(quiet({ raining: true, budget }));
        made += Math.max(0, s.drops.length - before);
      }
      return made;
    };
    expect(count(1)).toBeGreaterThan(count(0.3) * 2);
  });

  it("everything stays capped, and nothing is drawn below the floor", () => {
    const s = lit(1);
    for (let i = 0; i < 1200; i++) {
      if (i % 3 === 0) s.pet(tips);
      if (i % 5 === 0) s.glint(tips);
      s.step(quiet({ raining: true, mood: i % 400 < 200 ? "cheer" : "oops" }));
      expect(s.drops.length).toBeLessThanOrEqual(RAIN.max);
      expect(s.ripples.length).toBeLessThanOrEqual(RAIN.rippleMax);
      expect(s.sparks.length).toBeLessThanOrEqual(SPARK_MAX);
      for (const r of s.ripples) {
        expect(r.y).toBeLessThanOrEqual(FLOOR_Y + 0.6);
        expect(r.x).toBeGreaterThan(RAIN.poolX0);
        expect(r.x).toBeLessThan(RAIN.poolX1);
      }
      for (const tube of s.tubes) {
        expect(Number.isFinite(tube.level)).toBe(true);
        expect(tube.level).toBeLessThan(3.2);
      }
    }
  });

  it("a ripple is a ring that opens and fades; the second ring trails the first", () => {
    const r = { x: 0, y: FLOOR_Y, age: 0.2, life: 0.8, r: 6 };
    expect(rippleAlpha({ ...r, age: 0 })).toBe(0);
    expect(rippleAlpha({ ...r, age: 0.8 })).toBe(0);
    expect(rippleRadius({ ...r, age: 0.6 })).toBeGreaterThan(rippleRadius(r));
    expect(rippleRadius({ ...r, age: 0.8 })).toBeCloseTo(6, 6);
    expect(rippleAlpha({ ...r, age: 0.6 })).toBeLessThan(rippleAlpha(r));
    expect(rippleRadius(r, 0.16)).toBeLessThan(rippleRadius(r));
    expect(rippleAlpha({ ...r, age: 0.1 }, 0.16)).toBe(0);
  });
});

describe("neon worm: it stops", () => {
  it("settles after every mood, inside the worm's own budget", () => {
    const moods: Mood[] = ["idle", "watch", "listen", "think", "read", "speak", "cheer", "oops", "sleep"];
    for (const mood of moods) {
      const s = new NeonSim(seeded(9));
      // The animator's budget: alive for a while, then spent by 4.8 s.
      for (let i = 0; i < 400; i++) {
        const t = i * DT;
        const budget = Math.max(0, Math.min(1, (4.8 - t) / 1.2));
        const v = mood === "speak" && t < 2 ? 0.6 : 0;
        s.step(quiet({ mood, budget, raining: true, voice: v, drive: [v, v, v, v, v, v, v] }));
      }
      expect(s.moving(), mood).toBe(false);
      const before = JSON.stringify(s.tubes);
      run(s, 1, { mood, budget: 0, raining: true });
      expect(JSON.stringify(s.tubes), mood).toBe(before);
    }
  });

  it("settles on its own while the budget is still alive (a strike is not a loop)", () => {
    const s = new NeonSim(seeded(1));
    run(s, 4.5);
    expect(s.moving()).toBe(false);
  });

  it("reduced motion: steady at the resting level at once — no strike, no flicker, no rain", () => {
    const s = new NeonSim(seeded(1));
    s.step(quiet({ reduced: true, budget: 0, raining: true }));
    expect(s.moving()).toBe(false);
    for (const tube of s.tubes) {
      expect(tube.edges).toBeNull();
      expect(tube.warm).toBe(1);
      expect(tube.level).toBeCloseTo(SIGN.rest.idle, 6);
      expect(tube.glow).toBe(tube.level);
    }
    run(s, 1, { reduced: true, budget: 0, raining: true, mood: "oops" });
    expect(s.drops).toHaveLength(0);
    expect(s.moving()).toBe(false);
    const a = s.tubes.map((t) => t.level);
    run(s, 1, { reduced: true, budget: 0, raining: true, mood: "oops" });
    expect(s.tubes.map((t) => t.level)).toEqual(a);
  });

  it("the same seed replays the same scene", () => {
    const play = () => {
      const s = new NeonSim(seeded(42));
      const out: number[] = [];
      for (let i = 0; i < 240; i++) {
        if (i === 100) s.pet(tips);
        s.step(quiet({ raining: true, mood: i > 150 ? "oops" : "idle" }));
        out.push(s.mean(), s.drops.length, s.sparks.length);
      }
      return out;
    };
    expect(play()).toEqual(play());
  });
});
