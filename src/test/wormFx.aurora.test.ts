import { describe, expect, it } from "vitest";
import { AuroraSim, BREATH, FOOT_MAX, FROST, frostFerns, puffAlpha, puffRadius, type AuroraInput } from "@/lib/sprite/fx/auroraFx";
import { BASE_Y } from "@/lib/sprite/wormGeometry";
import { seeded } from "@/lib/sprite/wormFx";

/** The Aurora theme's worm: breath, aurora, frost (docs/worm-effects). */
const still = (over: Partial<AuroraInput> = {}): AuroraInput => ({
  dt: 1 / 60,
  mood: "idle",
  budget: 1,
  mouth: { at: { x: 60, y: 50 }, out: { x: -1, y: 0 } },
  tips: [{ x: 50, y: 30 }, { x: 70, y: 30 }],
  head: { x: 60, y: 45 },
  voice: 0,
  breath: 0,
  neck: 0,
  sky: 0.5,
  crown: 0,
  ...over,
});

describe("aurora worm: breath", () => {
  it("a louder voice puts out more breath, and throws it further", () => {
    const run = (voice: number) => {
      const s = new AuroraSim(seeded(1));
      let made = 0;
      let reach = 0;
      for (let i = 0; i < 60; i++) {
        const before = s.puffs.length;
        s.step(still({ mood: "speak", voice }));
        made += Math.max(0, s.puffs.length - before);
        for (const p of s.puffs) reach = Math.max(reach, 60 - p.x);
      }
      return { made, reach };
    };
    const quiet = run(0.2);
    const loud = run(0.9);
    expect(loud.made).toBeGreaterThan(quiet.made * 2);
    expect(loud.reach).toBeGreaterThan(quiet.reach);
  });

  it("silence while speaking puts out none", () => {
    const s = new AuroraSim(seeded(1));
    for (let i = 0; i < 60; i++) s.step(still({ mood: "speak", voice: 0 }));
    expect(s.puffs).toHaveLength(0);
  });

  it("breath shows on the exhale and not on the inhale", () => {
    const s = new AuroraSim(seeded(2));
    for (let i = 0; i < 30; i++) s.step(still({ breath: i / 30 }));
    expect(s.puffs).toHaveLength(0);
    for (let i = 0; i < 30; i++) s.step(still({ breath: 1 - i / 30 }));
    expect(s.puffs.length).toBeGreaterThan(0);
  });

  it("a puff swells and thins, and is gone by the end of its life", () => {
    const s = new AuroraSim(seeded(3));
    s.step(still({ mood: "speak", voice: 1 }));
    const p = { ...s.puffs[0] };
    const young = { ...p, age: 0.2 };
    const old = { ...p, age: p.life * 0.9 };
    expect(puffRadius(old)).toBeGreaterThan(puffRadius(young));
    expect(puffAlpha(old)).toBeLessThan(puffAlpha(young));
    expect(puffAlpha({ ...p, age: p.life })).toBe(0);
  });

  it("warm breath rises", () => {
    const s = new AuroraSim(seeded(4));
    for (let i = 0; i < 20; i++) s.step(still({ mood: "speak", voice: 0.8 }));
    const y0 = s.puffs.reduce((a, p) => a + p.y, 0) / s.puffs.length;
    const n = s.puffs.length;
    for (let i = 0; i < 40; i++) s.step(still({ mood: "speak", voice: 0 }));
    const y1 = s.puffs.slice(0, n).reduce((a, p) => a + p.y, 0) / Math.min(n, s.puffs.length);
    expect(y1).toBeLessThan(y0);
  });

  it("never holds more puffs than its cap, however long it talks", () => {
    const s = new AuroraSim(seeded(5));
    for (let i = 0; i < 1200; i++) s.step(still({ mood: "speak", voice: 1 }));
    expect(s.puffs.length).toBeLessThanOrEqual(BREATH.max);
  });
});

describe("aurora worm: light", () => {
  it("a thought reaching the neck lays a curtain from both feelers", () => {
    const s = new AuroraSim(seeded(6));
    for (let i = 0; i < 60; i++) s.step(still({ mood: "think", neck: 0.5 }));
    expect(s.feet[0].length).toBeGreaterThan(5);
    expect(s.feet[1].length).toBeGreaterThan(5);
  });

  it("no thought, no curtain", () => {
    const s = new AuroraSim(seeded(6));
    for (let i = 0; i < 60; i++) s.step(still({ mood: "think", neck: 0 }));
    expect(s.feet[0]).toHaveLength(0);
  });

  it("a pause between thoughts starts a new fold and does not bridge the gap", () => {
    const s = new AuroraSim(seeded(7));
    for (let i = 0; i < 20; i++) s.step(still({ neck: 0.5 }));
    for (let i = 0; i < 10; i++) s.step(still({ neck: 0 }));
    for (let i = 0; i < 20; i++) s.step(still({ neck: 0.5 }));
    expect(s.feet[0].filter((n) => n.cut)).toHaveLength(2);
  });

  it("a cheer throws a corona, once", () => {
    const s = new AuroraSim(seeded(8));
    s.step(still({ mood: "think" }));
    s.step(still({ mood: "cheer" }));
    const n = s.rays.length;
    expect(n).toBeGreaterThan(20);
    s.step(still({ mood: "cheer" }));
    expect(s.rays.length).toBe(n);
  });

  it("the curtain stays inside its cap", () => {
    const s = new AuroraSim(seeded(9));
    for (let i = 0; i < 2000; i++) s.step(still({ mood: "think", neck: 0.6, tips: [{ x: 50 + (i % 7), y: 30 }, { x: 70, y: 30 }] }));
    expect(s.feet[0].length).toBeLessThanOrEqual(FOOT_MAX);
  });
});

describe("aurora worm: it stops", () => {
  it("everything travelling is gone the moment the budget is spent", () => {
    const s = new AuroraSim(seeded(10));
    for (let i = 0; i < 60; i++) s.step(still({ mood: "speak", voice: 0.8, neck: 0.5 }));
    s.dust({ x: 60, y: 40 }, 10);
    expect(s.moving()).toBe(true);
    s.step(still({ budget: 0 }));
    expect(s.moving()).toBe(false);
  });

  it("emits nothing with no budget", () => {
    const s = new AuroraSim(seeded(11));
    for (let i = 0; i < 120; i++) s.step(still({ mood: "speak", voice: 1, neck: 1, budget: 0, breath: 1 - (i % 30) / 30 }));
    expect(s.moving()).toBe(false);
  });

  it("left alone it settles by itself", () => {
    const s = new AuroraSim(seeded(12));
    for (let i = 0; i < 30; i++) s.step(still({ mood: "speak", voice: 1 }));
    for (let i = 0; i < 60 * 4; i++) s.step(still());
    expect(s.moving()).toBe(false);
  });
});

describe("aurora worm: frost", () => {
  const ferns = frostFerns(seeded(7));

  it("grows from the floor up and never below it", () => {
    expect(ferns.length).toBeGreaterThan(150);
    for (const f of ferns) {
      expect(f.y0).toBeLessThanOrEqual(BASE_Y + 6 + 1e-6);
      expect(f.y1).toBeLessThanOrEqual(BASE_Y + 6 + 1e-6);
      expect(f.birth).toBeGreaterThanOrEqual(0);
      expect(f.birth).toBeLessThanOrEqual(1);
    }
  });

  it("branches at sixty degrees, as ice does", () => {
    // Barbs come in pairs from one node, 60 degrees either side of the stem:
    // so the two of a pair stand 120 degrees apart, give or take their wobble.
    let checked = 0;
    for (let i = 0; i < ferns.length; i++) {
      const a = ferns[i];
      const b = ferns.find((s, j) => j > i && s.x0 === a.x0 && s.y0 === a.y0 && s.w === a.w);
      if (!b || a.y1 >= BASE_Y + 6 - 1e-6 || b.y1 >= BASE_Y + 6 - 1e-6) continue;
      let d = Math.abs(Math.atan2(a.y1 - a.y0, a.x1 - a.x0) - Math.atan2(b.y1 - b.y0, b.x1 - b.x0)) % (Math.PI * 2);
      if (d > Math.PI) d = Math.PI * 2 - d;
      expect(d).toBeGreaterThan((2 * Math.PI) / 3 - 0.15);
      expect(d).toBeLessThan((2 * Math.PI) / 3 + 0.15);
      checked++;
    }
    expect(checked).toBeGreaterThan(20);
  });

  it("starts nearest the worm", () => {
    const early = ferns.filter((f) => f.birth < 0.2);
    const late = ferns.filter((f) => f.birth > 0.8);
    const mean = (l: typeof ferns) => l.reduce((a, f) => a + f.x0, 0) / l.length;
    expect(mean(early)).toBeGreaterThan(mean(late));
  });

  it("takes about a minute to grow, and one word to melt", () => {
    const s = new AuroraSim(seeded(13));
    s.chill(FROST.span / 2);
    expect(s.frost).toBeCloseTo(0.5, 2);
    s.chill(FROST.span);
    expect(s.frost).toBe(1);
    for (let i = 0; i < 90; i++) s.step(still({ mood: "speak", voice: 0.6 }));
    expect(s.frost).toBe(0);
    expect(s.frostA).toBe(0);
  });

  it("does not melt from quiet breathing", () => {
    const s = new AuroraSim(seeded(14));
    s.chill(FROST.span);
    for (let i = 0; i < 120; i++) s.step(still({ breath: 1 - (i % 60) / 60 }));
    expect(s.frost).toBe(1);
  });

  it("a touch melts it", () => {
    const s = new AuroraSim(seeded(15));
    s.chill(FROST.span);
    s.warm();
    for (let i = 0; i < 90; i++) s.step(still());
    expect(s.frost).toBe(0);
  });
});
