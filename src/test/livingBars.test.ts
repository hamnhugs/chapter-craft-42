import { describe, expect, it, vi, beforeEach, afterEach } from "vitest";
import { BAR_FX } from "@/lib/bar";
import { CELL as DUST_CELL, Dust, plate } from "@/lib/bar/chladniBar";
import { Beam, fringe } from "@/lib/bar/beamBar";
import { Gum } from "@/lib/bar/gumBar";
import { Water } from "@/lib/bar/meltwaterBar";
import { sprigs } from "@/lib/bar/vineBar";
import { strike } from "@/lib/bar/dischargeBar";
import { DelayLine, WormBridge, type BarEvent, type BarFrame, type WormLoad } from "@/lib/bar/barFx";
import { WormAnimator } from "@/lib/sprite/wormAnimator";
import { seeded } from "@/lib/sprite/wormFx";
import { THEMES } from "@/lib/themes";

/** The living bars (docs/living-bars): the physics, and the rules every bar holds. */
const ctx = () => {
  const bad: unknown[] = [];
  const grad = { addColorStop: () => {} };
  const p = new Proxy({} as Record<string, unknown>, {
    get: (o, k: string) => k in o ? o[k] : (...a: unknown[]) => {
      if (a.some((x) => typeof x === "number" && !Number.isFinite(x))) bad.push([k, a]);
      return /Gradient/.test(k) ? grad : k === "createImageData" ? { data: new Uint8ClampedArray((a[0] as number) * (a[1] as number) * 4) } : undefined;
    },
    set: (o, k: string, v) => { if (typeof v === "string" && /NaN|undefined|Infinity/.test(v)) bad.push([k, v]); o[k] = v; return true; },
  });
  return { ctx: p as unknown as CanvasRenderingContext2D, bad };
};
const worm = (over: Partial<WormLoad> = {}): WormLoad => ({ x: 300, load: 1, lean: 0, voice: 0, think: 0, breath: 0.5, alive: 0, mood: "idle", ...over });

describe("every theme's bar", () => {
  let made: ReturnType<typeof ctx>[] = [];
  beforeEach(() => { made = []; vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation((() => { const c = ctx(); made.push(c); return c.ctx; }) as never); });
  afterEach(() => { vi.restoreAllMocks(); });

  it("exists for every theme", () => expect(Object.keys(BAR_FX).sort()).toEqual(THEMES.map((t) => t.id).sort()));

  for (const t of THEMES) {
    const scene = async (reduced = false) => {
      const c = ctx(); made.push(c);
      const nudge = vi.fn(), rides: number[] = [];
      const fx = (await BAR_FX[t.id]()).default({ ctx: c.ctx, rng: seeded(5), nudge, ride: (y) => rides.push(y) });
      let time = 0;
      const run = (sec: number, over: Partial<BarFrame> = {}) => { for (let i = 0; i < sec * 60; i++) { time += 1 / 60; const left = over.left ?? 0.7, w = over.w ?? 340; fx.frame({ dt: 1 / 60, t: time, w, left, x0: w * (1 - left), heat: 0, worm: worm(), reduced, ...over }); } };
      return { fx, run, nudge, rides };
    };
    it(`${t.id}: survives anything, then stops`, async () => {
      const { fx, run } = await scene();
      run(1);
      for (const e of ["pet", "pop", "nod", "clause", "topic", "glint", "poke", "spend", "refill"] as BarEvent[]) { fx.event?.(e, 1, 200); run(0.2, { worm: worm({ voice: 0.8, think: 1, alive: 1, load: 2 }) }); }
      for (const left of [0, 0.01, 1]) { fx.event?.("poke", 1, 335); run(0.5, { left, heat: left < 0.5 ? 2 : 0, worm: worm({ voice: 1, alive: 1 }) }); }
      run(0.3, { w: 49 }); run(0.3, { worm: worm({ x: null }) });
      run(9);
      expect(fx.settled()).toBe(true);
      expect(made.flatMap((m) => m.bad)).toEqual([]);
    });
    it(`${t.id}: carries the worm, and a touch reaches it`, async () => {
      const { fx, run, nudge, rides } = await scene();
      run(6); rides.length = 0;
      fx.event?.("poke", 1, 180); run(2.5);
      expect(nudge).toHaveBeenCalled();
      fx.event?.("pet", 1, 300); run(1, { worm: worm({ load: 1.6, alive: 1 }) });
      expect(Math.max(...rides) - Math.min(...rides)).toBeGreaterThan(0.5);
    });
    it(`${t.id}: holds still when asked`, async () => {
      const { fx, run, rides } = await scene(true);
      run(1); rides.length = 0; run(0.5, { worm: worm({ voice: 1, think: 1 }) });
      expect(fx.settled()).toBe(true);
      expect(new Set(rides.map((r) => Math.round(r * 10))).size).toBeLessThanOrEqual(1);
    });
  }
});

it("a worm interrupted mid-syllable still comes to rest", () => {
  const a = new WormAnimator({ mood: "speak", rng: seeded(2) });
  for (let i = 0; i < 60; i++) { a.setVoice(0.8); a.step(1000 / 60); }
  a.setMood("idle");
  for (let i = 0; i < 60 * 12; i++) a.step(1000 / 60);
  expect(a.isSettled()).toBe(true);
});

describe("the physics", () => {
  it("water is neither made nor lost, and comes to rest", () => {
    const w = new Water(80); w.push(200, -90); w.push(60, 70);
    for (let i = 0; i < 60; i++) w.step(1 / 60, 0);
    expect(w.energy()).toBeGreaterThan(0.1);
    expect(Math.abs(w.volume())).toBeLessThan(0.05);
    w.step(1 / 60, 70); expect(Math.abs(w.volume())).toBeLessThan(0.05);
    for (let i = 0; i < 600; i++) w.step(1 / 60, 70);
    expect(w.energy()).toBeLessThan(0.06);
  });
  it("dust keeps its mass and gathers where the plate is still", () => {
    const d = new Dust(100), before = d.mass();
    for (let i = 0; i < 600; i++) d.shake(1 / 60, 0, (c) => plate(c / 100, 2), 0);
    expect(d.mass()).toBeCloseTo(before, 2);
    // Two waves: still at a quarter and three quarters, free in the middle.
    expect(d.rho[25]).toBeGreaterThan(3 * d.rho[50]);
    expect(DUST_CELL).toBeGreaterThan(0);
  });
  it("a beam sags under a load, most near it, and an unstressed one is dark", () => {
    const b = new Beam(); for (let i = 0; i < 900; i++) b.step(1 / 60, [[0.7, 1]]);
    expect(b.y(0.7)).toBeGreaterThan(0.5); expect(b.y(0.7)).toBeGreaterThan(b.y(0.1));
    expect(b.moving()).toBe(false);
    expect(Math.max(...fringe(0))).toBe(0);
  });
  it("gum remembers a foot, then lets go", () => {
    const g = new Gum(60); for (let i = 0; i < 180; i++) g.step(1 / 60, 150, 1);
    const pressed = g.y(29.5); expect(pressed).toBeLessThan(-1);
    for (let i = 0; i < 20; i++) g.step(1 / 60, null, 0); const soon = g.y(29.5);
    for (let i = 0; i < 400; i++) g.step(1 / 60, null, 0);
    expect(soon).toBeLessThan(-0.3); expect(Math.abs(g.y(29.5))).toBeLessThan(0.1);
  });
  it("the vine grows from the worm's end, the same every time", () => {
    const a = sprigs(300), b = sprigs(200);
    expect(sprigs(300)).toEqual(a);
    b.forEach((s, i) => expect(200 - s.x).toBeCloseTo(300 - a[i].x, 6));
  });
  it("a tube flashes, then holds", () => { expect(strike(0.1)).toBeLessThan(0.1); expect(strike(0.2)).toBeGreaterThan(0.5); expect(strike(2)).toBe(1); });
  it("a syllable arrives down the line later, then the line is quiet", () => {
    const d = new DelayLine(1); d.push(1, 1 / 60); for (let i = 0; i < 30; i++) d.push(0, 1 / 60);
    expect(d.at(0.5)).toBeGreaterThan(0.5); expect(d.at(0.1)).toBe(0); expect(d.empty()).toBe(false);
    for (let i = 0; i < 40; i++) d.push(0, 1 / 60); expect(d.empty()).toBe(true);
  });
  it("the bridge passes on beats, and stops when let go", () => {
    const b = new WormBridge(), f = vi.fn(), off = b.listen(f); b.beat("pet", 1); off(); b.beat("pet", 1); expect(f).toHaveBeenCalledTimes(1);
  });
});
