import { describe, expect, it } from "vitest";
import { DustSim, GATHER, GHOST, HEAD, PARTS, TUBE, afterglow, moteGlow, shaftAt, strikeLight, type DustInput, type Part } from "@/lib/sprite/fx/dustFx";
import { MOTES, SETTLE } from "@/components/themes/desolateLabRoom";
import { seeded } from "@/lib/sprite/wormFx";

/** The Desolate Lab's worm: dust as a clock, afterglow, the tube (docs/worm-effects). */
const body = (dx = 0, dy = 0): Part[] => {
  const parts: Part[] = [];
  for (let k = 0; k < 6; k++) parts.push({ x: 57 + dx * (k / 6), y: 118 - k * 10 + dy * (k / 6), r: 9 });
  parts.push({ x: 60 + dx, y: 48 + dy, r: 16 });
  parts.push({ x: 50 + dx, y: 28 + dy, r: 2.7 }, { x: 70 + dx, y: 28 + dy, r: 2.7 });
  return parts;
};
const still = (over: Partial<DustInput> = {}): DustInput => ({
  dt: 1 / 60,
  mood: "idle",
  budget: 1,
  parts: body(),
  mouth: { at: { x: 55, y: 52 }, out: { x: -1, y: 0 } },
  voice: 0,
  think: 0,
  ...over,
});
/** Move the whole worm sideways at `speed` view units a second for `sec`. */
const swing = (s: DustSim, speed: number, sec: number, over: Partial<DustInput> = {}) => {
  let x = 0;
  for (let i = 0; i < Math.round(sec * 60); i++) {
    x += speed / 60;
    s.step(still({ parts: body(x), ...over }));
  }
};

describe("dust worm: the clock", () => {
  it("gathers nothing during the room's hold, then fills over the room's span", () => {
    const s = new DustSim(seeded(1));
    s.gather(GATHER.hold, false);
    expect(s.dust[HEAD]).toBe(0);
    s.gather(GATHER.span / 2, false);
    expect(s.dust[HEAD]).toBeCloseTo(0.5, 5);
    expect(s.full()).toBe(false);
    s.gather(GATHER.span, false);
    expect(s.dust[HEAD]).toBe(1);
    expect(s.full()).toBe(true);
    expect(GATHER.hold + GATHER.span).toBe(SETTLE.done / 1000);
  });

  it("is the same whether the time comes in one piece or in ticks", () => {
    const a = new DustSim(seeded(1));
    const b = new DustSim(seeded(1));
    a.gather(40, false);
    for (let i = 0; i < 16; i++) b.gather(2.5, false);
    expect(b.dust[HEAD]).toBeCloseTo(a.dust[HEAD], 5);
  });

  it("gathers faster asleep", () => {
    const awake = new DustSim(seeded(1));
    const asleep = new DustSim(seeded(1));
    awake.gather(25, false);
    asleep.gather(25, true);
    expect(asleep.dust[HEAD]).toBeGreaterThan(awake.dust[HEAD] * 2);
  });
});

describe("dust worm: disturbance", () => {
  it("idle sway sheds nothing; a nod sheds a little; a pop sheds most", () => {
    const run = (speed: number) => {
      const s = new DustSim(seeded(1));
      s.fill(1);
      s.step(still());
      swing(s, speed, 0.2);
      return s.dust[HEAD];
    };
    expect(run(8)).toBe(1);
    const nod = run(50);
    const pop = run(150);
    expect(nod).toBeLessThan(1);
    expect(nod).toBeGreaterThan(0.6);
    expect(pop).toBeLessThan(0.1);
  });

  it("what is shed goes into the air, in proportion", () => {
    const run = (speed: number) => {
      const s = new DustSim(seeded(1));
      s.fill(1);
      s.step(still());
      swing(s, speed, 0.2);
      return s.motes.filter((m) => !m.haze).length;
    };
    expect(run(8)).toBe(0);
    expect(run(150)).toBeGreaterThan(run(50) * 2);
  });

  it("a clean worm throws nothing however hard it is shaken", () => {
    const s = new DustSim(seeded(1));
    s.step(still({ budget: 0 }));
    swing(s, 200, 0.3, { budget: 0 });
    expect(s.motes).toHaveLength(0);
    expect(s.ghosts).toHaveLength(0);
  });

  it("a touch wipes it clean", () => {
    const s = new DustSim(seeded(1));
    s.fill(1);
    s.step(still());
    s.wipe(true);
    for (let k = 0; k < PARTS; k++) expect(s.dust[k]).toBe(0);
    expect(s.motes.length).toBeGreaterThan(20);
  });

  it("a plosive blows dust; a held vowel does not; and it runs out", () => {
    const talk = (s: DustSim, frames: number, voice: (i: number) => number) => {
      for (let i = 0; i < frames; i++) s.step(still({ mood: "speak", voice: voice(i) }));
    };
    const held = new DustSim(seeded(1));
    held.fill(1);
    held.step(still({ mood: "speak", voice: 0.8 }));
    // (The onset of the vowel is itself an attack; after it, nothing.)
    const onset = held.floor;
    held.motes.length = 0;
    talk(held, 60, () => 0.8);
    expect(held.floor).toBe(onset);

    const syll = (i: number) => Math.max(0, Math.sin(i * 0.25));
    const plosive = new DustSim(seeded(1));
    plosive.fill(1);
    talk(plosive, 60, syll);
    expect(plosive.motes.length).toBeGreaterThan(held.motes.length + 4);
    expect(plosive.floor).toBeLessThan(1);

    // Nothing left to blow: nothing blown.
    const clean = new DustSim(seeded(1));
    talk(clean, 60, syll);
    expect(clean.motes.filter((m) => m.x < 50 && m.y > 100)).toHaveLength(0);
  });
});

describe("dust worm: it stops", () => {
  it("keeps the room's cap on motes under sustained shaking", () => {
    const s = new DustSim(seeded(1));
    for (let i = 0; i < 600; i++) {
      if (i % 20 === 0) s.fill(1);
      s.step(still({ parts: body(Math.sin(i * 0.5) * 30), mood: i % 100 < 50 ? "think" : "cheer", think: 1 }));
      expect(s.motes.length).toBeLessThanOrEqual(MOTES.max);
      expect(s.ghosts.length).toBeLessThanOrEqual(GHOST.max);
    }
  });

  it("is still once the budget is spent", () => {
    const s = new DustSim(seeded(1));
    s.fill(1);
    s.step(still({ mood: "sleep" }));
    s.step(still());
    swing(s, 150, 0.3, { think: 1 });
    expect(s.moving()).toBe(true);
    s.step(still({ budget: 0 }));
    expect(s.motes).toHaveLength(0);
    expect(s.ghosts).toHaveLength(0);
    expect(s.moving()).toBe(false);
  });

  it("settles by itself inside the worm's 4.8 s, budget or no", () => {
    const s = new DustSim(seeded(1));
    s.fill(1);
    s.step(still({ mood: "sleep" }));
    s.step(still());
    s.wipe(true);
    for (let i = 0; i < 4.8 * 60; i++) s.step(still());
    expect(s.ghosts).toHaveLength(0);
    expect(s.light).toBe(1);
    // Only the room's own few motes are left, and they go with the budget.
    expect(s.motes.length).toBeLessThan(12);
  });

  it("replays exactly from a seed", () => {
    const run = () => {
      const s = new DustSim(seeded(9));
      s.fill(1);
      s.step(still());
      swing(s, 120, 0.3);
      return s.motes.map((m) => [m.x, m.y]);
    };
    expect(run()).toEqual(run());
  });
});

describe("dust worm: afterglow", () => {
  it("a swaying worm leaves no ghost; a fast one does", () => {
    const slow = new DustSim(seeded(1));
    slow.step(still());
    swing(slow, 10, 0.5);
    expect(slow.ghosts).toHaveLength(0);
    const fast = new DustSim(seeded(1));
    fast.step(still());
    swing(fast, 140, 0.2);
    expect(fast.ghosts.length).toBeGreaterThan(3);
  });

  it("decays like a phosphor: a flash that is gone in a tenth of a second, a tail that reaches zero", () => {
    expect(afterglow(0).flash).toBeGreaterThan(afterglow(0).tail * 5);
    expect(afterglow(0.15).flash).toBeLessThan(afterglow(0.15).tail);
    let last = Infinity;
    for (let t = 0; t < GHOST.life; t += 0.02) {
      const g = afterglow(t);
      expect(g.flash + g.tail).toBeLessThanOrEqual(last);
      last = g.flash + g.tail;
    }
    expect(afterglow(GHOST.life)).toEqual({ flash: 0, tail: 0 });
  });
});

describe("dust worm: the tube", () => {
  it("is off asleep and strikes on waking: failed flashes, then it catches", () => {
    const s = new DustSim(seeded(3));
    s.step(still({ mood: "sleep" }));
    expect(s.light).toBe(0);
    let flashes = 0;
    let was = 0;
    let ember = 0;
    for (let i = 0; i < 4 * 60; i++) {
      s.step(still());
      if (s.light > 0.3 && was <= 0.3) flashes++;
      was = s.light;
      ember = Math.max(ember, s.ember);
    }
    // One to three that fail, and the one that holds.
    expect(flashes).toBeGreaterThanOrEqual(2);
    expect(flashes).toBeLessThanOrEqual(4);
    expect(ember).toBeGreaterThan(0.9);
    expect(s.light).toBe(1);
    expect(s.ember).toBe(0);
    // Only the room's own motes are still about; they go with the budget.
    s.step(still({ budget: 0 }));
    expect(s.moving()).toBe(false);
  });

  it("never flashes more than three times in a second", () => {
    expect(1 / TUBE.gap).toBeLessThan(3);
    for (const n of [1, 2, 3]) {
      const ups: number[] = [];
      let was = 0;
      for (let t = 0; t < 4; t += 1 / 120) {
        const l = strikeLight(t, n).light;
        if (l > was + 0.2) ups.push(t);
        was = l;
      }
      expect(ups).toHaveLength(n + 1);
      for (let i = 3; i < ups.length; i++) expect(ups[i] - ups[i - 3]).toBeGreaterThan(1);
    }
  });

  it("does not strike without a budget", () => {
    const s = new DustSim(seeded(1));
    s.step(still({ mood: "sleep", budget: 0 }));
    s.step(still({ budget: 0 }));
    expect(s.light).toBe(1);
    expect(s.moving()).toBe(false);
  });
});

describe("dust worm: light and motes", () => {
  it("the shaft falls on the worm and not on the far corners", () => {
    expect(shaftAt(60, 60)).toBeGreaterThan(0.5);
    expect(shaftAt(-110, 120)).toBe(0);
    expect(shaftAt(120, -90)).toBe(0);
  });

  it("a mote is there at once and gone at the end of its life", () => {
    expect(moteGlow(0.1, 2)).toBe(1);
    expect(moteGlow(2, 2)).toBe(0);
    expect(moteGlow(1.9, 2)).toBeLessThan(0.2);
  });

  it("dust knocked from above lands on the head", () => {
    const s = new DustSim(seeded(1));
    s.step(still());
    s.step(still({ mood: "oops" }));
    expect(s.motes.some((m) => m.fall)).toBe(true);
    for (let i = 0; i < 180; i++) s.step(still({ mood: "oops" }));
    expect(s.dust[HEAD]).toBeGreaterThan(0.1);
    expect(s.motes.some((m) => m.fall)).toBe(false);
  });
});
