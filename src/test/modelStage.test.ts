import { describe, expect, it } from "vitest";
import { STAGES } from "@/lib/modelStage";
import { ambientClock, LIVE_S, spring, STOP_S, type StageFrame } from "@/lib/modelStage/stage";
import { dustDepth, lamp } from "@/lib/modelStage/dust";
import { strike } from "@/lib/modelStage/neon";
import { THEMES, type ThemeId } from "@/lib/themes";

/** Records every call, and refuses numbers a real canvas would choke on. */
function fakeCtx() {
  const calls: string[] = [];
  const grad = { addColorStop: (o: number) => { if (!(o >= 0 && o <= 1)) throw new Error(`stop ${o}`); } };
  const ctx = new Proxy({} as Record<string, unknown>, {
    get: (t, k: string) => k in t ? t[k] : (...a: unknown[]) => {
      for (const v of a) if (typeof v === "number" && !Number.isFinite(v)) throw new Error(`${k}(${a})`);
      if ((k === "arc" && (a[2] as number) < 0) || (k === "createRadialGradient" && ((a[2] as number) < 0 || (a[5] as number) < 0))) throw new Error(`negative radius in ${k}`);
      calls.push(`${k}:${a.map((v) => typeof v === "number" ? v.toFixed(3) : typeof v).join()}`);
      return k.startsWith("create") ? grad : k === "measureText" ? { width: 40 } : undefined;
    },
    set: (t, k: string, v) => { t[k] = v; return true; },
  });
  return { ctx: ctx as unknown as CanvasRenderingContext2D, calls };
}
const colors = { bg: "#000", fg: "#fff", muted: "#888", primary: "#f00", accent: "#0f0", ring: "#00f", tertiary: "#0ff", border: "#333" };
const frame = (over: Partial<StageFrame>, ctx: CanvasRenderingContext2D): StageFrame => ({
  ctx, w: 560, h: 180, plot: { x: 260, y: 20, w: 284, h: 136 }, t: 1, clock: 1, chosen: -1,
  series: Array.from({ length: 30 }, (_, i) => i / 29), peak: "11.5T", ageDays: 40, colors, dark: true, labelFont: "monospace", ...over,
});

describe("every theme has a stage", () => {
  it("covers the registry", () => {
    expect(Object.keys(STAGES).sort()).toEqual(THEMES.map((t) => t.id).sort());
  });
  it.each(THEMES.map((t) => t.id))("%s draws at any moment, with or without a chart", async (id: ThemeId) => {
    const paint = (await STAGES[id]()).default;
    for (const t of [0, 0.05, 0.4, 1.2, 1.6, 5, 60])
      for (const chosen of [-1, 0, 0.3, 1.2, 60])
        for (const series of [null, [1], [0, 0, 0], frame({}, {} as never).series]) {
          const { ctx, calls } = fakeCtx();
          paint(frame({ t, chosen, series, clock: ambientClock(t) }, ctx));
          expect(calls.length).toBeGreaterThan(0);
        }
  });
  it.each(THEMES.map((t) => t.id))("%s is a pure function of the frame", async (id: ThemeId) => {
    const paint = (await STAGES[id]()).default;
    const a = fakeCtx(), b = fakeCtx();
    paint(frame({ t: 2, chosen: 0.4 }, a.ctx));
    paint(frame({ t: 2, chosen: 0.4 }, b.ctx));
    expect(a.calls).toEqual(b.calls);
  });
});

describe("motion", () => {
  it("comes to a stop inside five seconds", () => {
    expect(ambientClock(1)).toBe(1);
    expect(ambientClock(STOP_S)).toBe(ambientClock(500));
    expect(STOP_S).toBeLessThan(5);
    let last = ambientClock(LIVE_S);
    for (let t = LIVE_S; t < 6; t += 0.05) { const c = ambientClock(t); expect(c).toBeGreaterThanOrEqual(last - 1e-9); last = c; }
  });
  it("ends every entrance fully arrived", () => {
    expect(spring(1)).toBe(1);
    expect(lamp(2)).toBe(1);
    expect(strike(10)).toBeCloseTo(1);
  });
  it("lays more dust on older models", () => {
    expect(dustDepth(0)).toBe(0);
    expect(dustDepth(30)).toBeLessThan(dustDepth(400));
    expect(dustDepth(5000)).toBe(1);
  });
});
