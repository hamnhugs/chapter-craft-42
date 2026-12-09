import { describe, it, expect } from "vitest";
import { seeded } from "@/lib/sprite/wormFx";
import type { Mood } from "@/lib/sprite/wormAnimator";
import {
  BUBBLE, CRYSTAL_MAX, POP, STRAND, GumSim, bubbleRadius, filmOpacity, mixHex, strandBreakTime, strandWidth,
  stripeInks, stripeStrength, STRIPE_INKS, type GumInput,
} from "@/lib/sprite/fx/gumFx";
import { FLAVOR } from "@/components/themes/fruitStripeRoomFlavor";

/**
 * Fruit Stripe's worm effect — the pure half (gumFx.ts).
 *
 * WHAT THIS PROTECTS.
 *
 *   1. IT STOPS. The bubble is a ring of springs and the pop is a handful of
 *      ropes: either could ring for ever. The host's frame loop runs until
 *      the effect says it has settled, so "a bubble that never quite stops
 *      wobbling" is a worm that never stops drawing (and fails SC 2.2.2).
 *   2. THE BUBBLE IS THE THINKING. It grows only while the worm thinks, grows
 *      faster on a thought pulse, never passes its cap, and pops when the
 *      thinking ends.
 *   3. NOTHING BLOWS UP. Position-based dynamics goes to NaN quietly; a NaN
 *      in a canvas path draws nothing and throws nothing.
 *   4. REDUCED MEANS STILL: no bubble simulated, nothing thrown.
 */

const DT = 1 / 60;

function input(over: Partial<GumInput> = {}): GumInput {
  return {
    dt: DT,
    mood: "think",
    budget: 1,
    reduced: false,
    mouth: { at: { x: 47, y: 86 }, out: { x: -1, y: 0 } },
    lips: { x: 50, y: 86 },
    head: { p: { x: 55, y: 81 }, forward: { x: 0.7, y: -0.7 }, normal: { x: 0.7, y: 0.7 }, r: 17.8 },
    tips: [{ x: 44, y: 58 }, { x: 82, y: 91 }],
    breath: 0,
    think: 1,
    neck: 0,
    ...over,
  };
}

function run(sim: GumSim, seconds: number, over: Partial<GumInput> | ((t: number) => Partial<GumInput>) = {}) {
  const n = Math.round(seconds / DT);
  for (let k = 0; k < n; k++) sim.step(input(typeof over === "function" ? over(k * DT) : over));
}

const finite = (sim: GumSim) => {
  const b = sim.bubble;
  if (b) for (let k = 0; k < BUBBLE.n; k++) if (!Number.isFinite(b.x[k]) || !Number.isFinite(b.y[k])) return false;
  for (const r of sim.ropes) for (let j = 0; j < POP.m; j++) if (!Number.isFinite(r.x[j]) || !Number.isFinite(r.y[j])) return false;
  for (const c of sim.crystals) if (!Number.isFinite(c.x) || !Number.isFinite(c.y)) return false;
  return true;
};

describe("gum film", () => {
  it("a small bubble is solid and a big one is see-through", () => {
    expect(filmOpacity(BUBBLE.rMin)).toBeGreaterThan(0.99);
    expect(filmOpacity(BUBBLE.rMax)).toBeLessThan(0.4);
    expect(filmOpacity(BUBBLE.rMax)).toBeGreaterThan(0.2);
    for (let r = 3; r < BUBBLE.rMax; r++) expect(filmOpacity(r + 1)).toBeLessThanOrEqual(filmOpacity(r));
  });

  it("the radius grows with air and never passes the cap", () => {
    expect(bubbleRadius(0)).toBe(BUBBLE.rMin);
    expect(bubbleRadius(-3)).toBe(BUBBLE.rMin);
    expect(bubbleRadius(1)).toBeGreaterThan(bubbleRadius(0.5));
    expect(bubbleRadius(1e6)).toBeLessThanOrEqual(BUBBLE.rMax);
  });
});

describe("the bubble", () => {
  it("is blown by thinking, and grows for as long as it lasts", () => {
    const sim = new GumSim(seeded(1));
    run(sim, 0.6);
    const r1 = sim.shape()!.r;
    run(sim, 1.2);
    const r2 = sim.shape()!.r;
    run(sim, 1.7);
    const r3 = sim.shape()!.r;
    expect(r1).toBeGreaterThan(BUBBLE.rMin);
    expect(r2).toBeGreaterThan(r1 + 3);
    expect(r3).toBeGreaterThan(r2 + 2);
    expect(finite(sim)).toBe(true);
  });

  it("a thought pulse at the neck is a puff of air", () => {
    const quiet = new GumSim(seeded(1));
    const pulsed = new GumSim(seeded(1));
    run(quiet, 1.5);
    run(pulsed, 1.5, { neck: 0.6 });
    expect(pulsed.bubble!.air).toBeGreaterThan(quiet.bubble!.air * 1.5);
  });

  it("caps, however long the thinking goes on", () => {
    const sim = new GumSim(seeded(1));
    run(sim, 60, { neck: 1 });
    expect(sim.shape()!.r).toBeLessThanOrEqual(BUBBLE.rMax * 1.03);
    expect(finite(sim)).toBe(true);
  });

  it("holds its area: the ring stays close to the radius it is held to", () => {
    const sim = new GumSim(seeded(1));
    run(sim, 3);
    const sh = sim.shape()!;
    expect(Math.abs(sh.r - sim.bubble!.R)).toBeLessThan(sim.bubble!.R * 0.08);
  });

  it("lags behind a moving head, then comes to rest", () => {
    const sim = new GumSim(seeded(1));
    run(sim, 3);
    const before = sim.shape()!;
    // The head jerks 10 units right in one frame.
    const moved = { mouth: { at: { x: 57, y: 86 }, out: { x: -1, y: 0 } } };
    sim.step(input(moved));
    const after = sim.shape()!;
    expect(after.x - before.x).toBeGreaterThan(0.2);
    expect(after.x - before.x).toBeLessThan(9);
    expect(sim.moving()).toBe(true);
    run(sim, 5, { ...moved, think: 0 });
    expect(sim.bubble!.speed).toBeLessThan(0.4);
    expect(sim.shape()!.x - before.x).toBeCloseTo(10, 0);
    expect(finite(sim)).toBe(true);
  });

  it("holds perfectly still once the motion budget is spent", () => {
    const sim = new GumSim(seeded(1));
    run(sim, 2);
    sim.step(input({ mouth: { at: { x: 60, y: 80 }, out: { x: -1, y: 0 } } }));
    sim.step(input({ budget: 0, think: 0 }));
    expect(sim.bubble).not.toBeNull();
    expect(sim.moving()).toBe(false);
    const x0 = Array.from(sim.bubble!.x);
    run(sim, 1, { budget: 0, think: 0 });
    expect(Array.from(sim.bubble!.x)).toEqual(x0);
  });

  it("survives a long frame and a violent head", () => {
    const sim = new GumSim(seeded(1));
    run(sim, 2);
    for (let k = 0; k < 120; k++) {
      sim.step(input({ dt: 0.05, mouth: { at: { x: 47 + (k % 2) * 40, y: 86 - (k % 3) * 30 }, out: { x: -1, y: 0 } } }));
    }
    expect(finite(sim)).toBe(true);
  });
});

describe("the pop", () => {
  const popped = (mood: Mood = "idle", seed = 3) => {
    const sim = new GumSim(seeded(seed));
    run(sim, 3);
    sim.step(input({ mood, think: 0 }));
    return sim;
  };

  it("happens when the thinking ends: petals, sugar, ropes", () => {
    const sim = popped();
    expect(sim.bubble).toBeNull();
    expect(sim.ropes.length).toBeGreaterThanOrEqual(5);
    expect(sim.ropes.length).toBeLessThanOrEqual(POP.maxRopes);
    expect(sim.crystals.length).toBeGreaterThan(0);
    expect(sim.snaps.length).toBe(1);
    expect(sim.moving()).toBe(true);
  });

  it("the ropes stick to the face and a feeler, then are all reeled in", () => {
    const sim = popped();
    run(sim, 0.5, { mood: "idle", think: 0 });
    const stuck = sim.ropes.filter((r) => r.stuck[POP.m - 1] !== 0).length;
    expect(stuck).toBeGreaterThanOrEqual(3);
    expect(sim.ropes.some((r) => r.stuck[POP.m - 1] >= 2)).toBe(true);
    expect(finite(sim)).toBe(true);
    run(sim, 1.0, { mood: "idle", think: 0 });
    expect(sim.ropes.length).toBe(0);
    expect(sim.moving()).toBe(false);
  });

  it("a rope never gets longer than the film it was torn from", () => {
    const sim = popped();
    for (let k = 0; k < 90; k++) {
      sim.step(input({ mood: "idle", think: 0 }));
      for (const r of sim.ropes) expect(r.ell).toBeLessThanOrEqual(1);
    }
  });

  it("an oops lets it down instead: no bang, no sugar, and it is gone inside two seconds", () => {
    const sim = popped("oops");
    expect(sim.bubble).not.toBeNull();
    expect(sim.bubble!.sagFrom).toBeGreaterThan(0);
    run(sim, 0.6, { mood: "oops", think: 0 });
    expect(sim.bubble).toBeNull();
    expect(sim.crystals.length).toBe(0);
    expect(sim.snaps.length).toBe(0);
    expect(sim.ropes.length).toBeGreaterThan(0);
    expect(sim.ropes.every((r) => r.sad)).toBe(true);
    run(sim, 1.6, { mood: "oops", think: 0 });
    expect(sim.moving()).toBe(false);
  });

  it("a pet pops it, with more sugar — and does nothing when there is no bubble", () => {
    const sim = new GumSim(seeded(3));
    run(sim, 2);
    expect(sim.pet(input())).toBe(true);
    expect(sim.bubble).toBeNull();
    expect(sim.crystals.length).toBeGreaterThan(9);
    expect(sim.pet(input())).toBe(false);
    // …and it does not blow a second one for the same thought.
    run(sim, 2.5);
    expect(sim.bubble).toBeNull();
    // A new thought does.
    run(sim, 0.1, { mood: "idle", think: 0 });
    run(sim, 0.5);
    expect(sim.bubble).not.toBeNull();
  });

  it("a bubble too small to tear is just taken back", () => {
    const sim = new GumSim(seeded(3));
    run(sim, 0.1);
    sim.step(input({ mood: "idle", think: 0 }));
    expect(sim.bubble).toBeNull();
    expect(sim.ropes.length).toBe(0);
    expect(sim.moving()).toBe(false);
  });

  it("everything in flight dies with the motion budget", () => {
    const sim = popped();
    sim.stretch(1);
    sim.glint(0);
    run(sim, 0.1, { mood: "idle", think: 0 });
    expect(sim.moving()).toBe(true);
    sim.step(input({ mood: "idle", think: 0, budget: 0 }));
    expect(sim.ropes.length + sim.crystals.length + sim.strands.length + sim.sparks.length + sim.snaps.length).toBe(0);
    expect(sim.moving()).toBe(false);
  });

  it("replays exactly from a seed", () => {
    const a = popped("idle", 9);
    const b = popped("idle", 9);
    run(a, 0.3, { mood: "idle", think: 0 });
    run(b, 0.3, { mood: "idle", think: 0 });
    expect(a.ropes.length).toBe(b.ropes.length);
    expect(Array.from(a.ropes[0].x)).toEqual(Array.from(b.ropes[0].x));
    expect(a.crystals.map((c) => c.x)).toEqual(b.crystals.map((c) => c.x));
  });
});

describe("reduced motion", () => {
  it("simulates no bubble and throws nothing", () => {
    const sim = new GumSim(seeded(1));
    run(sim, 3, { reduced: true, budget: 0 });
    expect(sim.bubble).toBeNull();
    sim.stretch(1);
    sim.glint(0);
    expect(sim.pet(input({ reduced: true, budget: 0 }))).toBe(false);
    run(sim, 0.1, { reduced: true, budget: 0, mood: "cheer" });
    expect(sim.strands.length + sim.sparks.length + sim.crystals.length + sim.ropes.length).toBe(0);
    expect(sim.moving()).toBe(false);
  });
});

describe("sugar, strands, foil", () => {
  it("the crystals stay capped under a storm of bursts and all land", () => {
    const sim = new GumSim(seeded(1));
    for (let k = 0; k < 200; k++) {
      sim.sugar(40, 60, 12, 90, 6);
      sim.step(input({ mood: "idle", think: 0 }));
      expect(sim.crystals.length).toBeLessThanOrEqual(CRYSTAL_MAX);
    }
    run(sim, 1.2, { mood: "idle", think: 0 });
    expect(sim.crystals.length).toBe(0);
  });

  it("a stretch draws threads that thin exponentially, break and are gone", () => {
    const sim = new GumSim(seeded(1));
    sim.step(input({ mood: "idle", think: 0 }));
    for (let k = 0; k < 20; k++) sim.stretch(1);
    expect(sim.strands.length).toBeGreaterThan(0);
    expect(sim.strands.length).toBeLessThanOrEqual(STRAND.max);
    const s = { j: 0, side: 1 as const, age: 0, h0: 2 };
    expect(strandWidth(s)).toBe(2);
    expect(strandWidth({ ...s, age: STRAND.tau })).toBeCloseTo(2 / Math.E, 5);
    expect(strandWidth({ ...s, age: strandBreakTime() })).toBeCloseTo(2 * STRAND.breakAt, 5);
    run(sim, 0.7, { mood: "idle", think: 0 });
    expect(sim.strands.length).toBe(0);
    expect(sim.moving()).toBe(false);
  });

  it("a cheer stretches it; a harder pop draws more threads", () => {
    const sim = new GumSim(seeded(1));
    sim.step(input({ mood: "idle", think: 0 }));
    sim.step(input({ mood: "cheer", think: 0 }));
    expect(sim.strands.length).toBeGreaterThan(0);
    let soft = 0;
    let hard = 0;
    const a = new GumSim(seeded(5));
    a.step(input({ mood: "idle", think: 0 }));
    for (let k = 0; k < 40; k++) {
      a.stretch(0.1);
      soft += a.strands.length;
      a.stretch(1);
      hard += a.strands.length;
    }
    expect(hard).toBeGreaterThan(soft);
  });

  it("foil glints are few and short", () => {
    const sim = new GumSim(seeded(1));
    sim.step(input({ mood: "idle", think: 0 }));
    for (let k = 0; k < 20; k++) sim.glint(k % 2);
    expect(sim.sparks.length).toBeLessThanOrEqual(4);
    run(sim, 0.7, { mood: "idle", think: 0 });
    expect(sim.moving()).toBe(false);
  });
});

describe("the stripes", () => {
  it("a swollen bead is stretched thin and its print pales", () => {
    expect(stripeStrength(0)).toBe(1);
    expect(stripeStrength(-0.8)).toBe(1);
    expect(stripeStrength(0.3)).toBeLessThan(0.9);
    expect(stripeStrength(1)).toBeLessThan(0.2);
    expect(stripeStrength(1)).toBeGreaterThan(0);
    for (let s = 0; s < 1; s += 0.1) expect(stripeStrength(s + 0.1)).toBeLessThanOrEqual(stripeStrength(s));
  });

  it("five flavours, full strength when fresh and nearly the gum's own colour when gone", () => {
    expect(stripeInks(1)).toHaveLength(5);
    expect(stripeInks(1)).toEqual(STRIPE_INKS.map((c) => mixHex(c, c, 0)));
    const rgb = (s: string) => s.match(/\d+/g)!.map(Number);
    const spread = (list: string[]) => {
      const cs = list.map(rgb);
      return Math.max(...cs.map((c) => c[1])) - Math.min(...cs.map((c) => c[1]));
    };
    expect(spread(stripeInks(FLAVOR.floor))).toBeLessThan(spread(stripeInks(1)) * 0.25);
    expect(spread(stripeInks(0.8))).toBeLessThan(spread(stripeInks(1)));
    expect(spread(stripeInks(0.8))).toBeGreaterThan(spread(stripeInks(FLAVOR.floor)));
  });

  it("mixes hex colours", () => {
    expect(mixHex("#000000", "#ffffff", 0)).toBe("rgb(0,0,0)");
    expect(mixHex("#000000", "#ffffff", 1)).toBe("rgb(255,255,255)");
    expect(mixHex("#000000", "#ffffff", 0.5)).toBe("rgb(128,128,128)");
  });
});
