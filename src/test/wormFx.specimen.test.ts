import { describe, it, expect } from "vitest";
import { poseWorm, REST_PARAMS, type Vec, type WormParams } from "@/lib/sprite/wormGeometry";
import { WormAnimator, type Mood } from "@/lib/sprite/wormAnimator";
import { beadsOf, seeded, tipsOf } from "@/lib/sprite/wormFx";
import {
  alphaGain,
  curvatures,
  EEG,
  EegTrace,
  fattest,
  headLean,
  LOCK_TOTAL,
  MIN_MM,
  MM,
  NOMINAL_MM,
  SPLIT,
  SpecimenSim,
  spineLength,
  tightest,
  type EegInput,
} from "@/lib/sprite/fx/specimenFx";

/**
 * Dexter's Lab's worm effect: the lab measures the worm.
 *
 * What this protects: every figure on the drawing is a real quantity of the
 * rig (so the measuring functions are pinned against shapes whose answer is
 * known), the EEG's squiggles each trace to their signal, and the whole thing
 * stops when the worm does.
 */

const DT = 1 / 60;
const QUIET: EegInput = { sleep: 0, think: 0, lid: 0, blink: 0, lookX: 0, voice: 0 };

/** Root-mean-square of the newest `n` samples. */
function rms(e: EegTrace, n: number): number {
  let s = 0;
  for (let k = 0; k < n; k++) s += e.at(k) ** 2;
  return Math.sqrt(s / n);
}
/** How often the newest `n` samples cross zero, per second: twice the rate. */
function crossings(e: EegTrace, n: number): number {
  let c = 0;
  for (let k = 1; k < n; k++) if (e.at(k) > 0 !== e.at(k - 1) > 0) c++;
  return c / (n / EEG.fs);
}
function run(e: EegTrace, seconds: number, i: EegInput) {
  for (let t = 0; t < seconds; t += DT) e.step(DT, i);
}

/** Drive the sim from the real animator, as the component does. */
function harness(mood: Mood, opts: { reduced?: boolean } = {}) {
  const anim = new WormAnimator({ mood, rng: seeded(3), reduced: opts.reduced });
  const sim = new SpecimenSim(seeded(5));
  let p: WormParams = REST_PARAMS;
  const step = (voice = 0) => {
    if (anim.getMood() === "speak") anim.setVoice(voice, 0);
    p = anim.step(DT * 1000);
    const pose = poseWorm(p);
    const speaking = anim.getMood() === "speak";
    const sig = anim.signals;
    sim.step({
      dt: DT,
      mood: anim.getMood(),
      budget: opts.reduced ? 0 : Math.max(sig.alive, speaking && sig.voice > 0.01 ? 1 : 0),
      reduced: !!opts.reduced,
      spine: pose.spine,
      head: pose.head,
      beads: beadsOf(pose),
      tips: tipsOf(pose),
      swell: [p.swell0, p.swell1, p.swell2, p.swell3, p.swell4, p.swell5],
      lid: p.lidL,
      blink: sig.blink,
      lookX: p.lookX,
      voice: speaking ? sig.voice : 0,
      think: sig.think,
      roomBeta: false,
    });
    return pose;
  };
  const run = (seconds: number, voice = 0) => {
    for (let t = 0; t < seconds; t += DT) step(voice);
  };
  return { anim, sim, step, run, params: () => p };
}

describe("specimen: the measurements are real", () => {
  it("measures arc length as the sum of the segments", () => {
    const line: Vec[] = Array.from({ length: 16 }, (_, i) => ({ x: 10, y: 100 - i * 4 }));
    expect(spineLength(line)).toBeCloseTo(60, 6);
    // The rest pose is the nominal the tolerance is quoted against.
    expect(spineLength(poseWorm(REST_PARAMS).spine) * MM).toBeCloseTo(NOMINAL_MM, 1);
  });

  it("finds the curvature of a circle to be one over its radius, signed", () => {
    const R = 25;
    const arc = (dir: number): Vec[] => Array.from({ length: 16 }, (_, i) => ({ x: Math.cos(i * 0.1 * dir) * R, y: Math.sin(i * 0.1 * dir) * R }));
    const k = curvatures(arc(1), new Float32Array(16));
    for (let i = 0; i < 16; i++) expect(k[i]).toBeCloseTo(1 / R, 4);
    const back = curvatures(arc(-1), new Float32Array(16));
    for (let i = 0; i < 16; i++) expect(back[i]).toBeCloseTo(-1 / R, 4);
    const flat = curvatures(Array.from({ length: 16 }, (_, i) => ({ x: i, y: 0 })), new Float32Array(16));
    expect(Math.max(...flat.map(Math.abs))).toBe(0);
  });

  it("puts the osculating circle on the tightest bend", () => {
    // Straight, then one kink at node 9.
    const pts: Vec[] = Array.from({ length: 16 }, (_, i) => (i <= 9 ? { x: 0, y: -i * 4 } : { x: (i - 9) * 3, y: -36 - (i - 9) * 2.6 }));
    // (Smoothing over three shares the kink with its neighbours.)
    expect(Math.abs(tightest(curvatures(pts, new Float32Array(16))) - 9)).toBeLessThanOrEqual(1);
  });

  it("reads the head's lean from plumb", () => {
    expect(headLean(-Math.PI / 2)).toBeCloseTo(0);
    expect(headLean(0)).toBeCloseTo(Math.PI / 2);
    expect(headLean(Math.PI)).toBeCloseTo(-Math.PI / 2);
    expect(Math.abs(headLean(-Math.PI / 2 + 7 * Math.PI))).toBeCloseTo(Math.PI);
  });

  it("hangs the diameter leader on the bead the voice is in, and does not hunt in silence", () => {
    expect(fattest([0, 0.1, 0.5, 0.2, 0, 0], 3)).toBe(2);
    expect(fattest([0, 0, 0, 0, 0, 0.3], 2)).toBe(5);
    expect(fattest([0, 0.01, 0.02, 0, 0, 0], 4)).toBe(4);
    // Never the tail tip.
    expect(fattest([0.9, 0.2, 0, 0, 0, 0], 4)).toBe(1);
  });

  it("follows the live rig: a stretch reads longer, a slump goes out of tolerance", () => {
    const idle = harness("idle");
    idle.run(2);
    const cheer = harness("cheer");
    cheer.run(2);
    const oops = harness("oops");
    oops.run(2);
    expect(cheer.sim.lengthMm).toBeGreaterThan(idle.sim.lengthMm + 3);
    expect(idle.sim.lengthMm).toBeGreaterThan(MIN_MM);
    expect(idle.sim.tol).toBe(0);
    expect(oops.sim.lengthMm).toBeLessThan(MIN_MM);
    expect(oops.sim.tol).toBe(1);
    expect(cheer.sim.stamp).toBe(1);
    expect(idle.sim.stamp).toBe(0);
    // The figure shown is the bead's own diameter.
    const pose = idle.step();
    expect(idle.sim.diaMm).toBeCloseTo(2 * beadsOf(pose)[idle.sim.bead].r * MM, 5);
  });

  it("walks the leader down the body as a syllable travels", () => {
    const h = harness("idle");
    h.run(0.3);
    h.anim.setMood("speak");
    const seen = new Set<number>();
    for (let t = 0; t < 1.2; t += DT) {
      h.step(t < 0.15 ? 1 : 0);
      seen.add(h.sim.bead);
    }
    expect(seen.size).toBeGreaterThanOrEqual(3);
  });
});

describe("specimen: the EEG is honest", () => {
  it("draws alpha at rest, near 10 Hz", () => {
    const e = new EegTrace(seeded(1));
    run(e, 3, QUIET);
    expect(e.band).toBe("alpha");
    const hz = crossings(e, 300) / 2;
    expect(hz).toBeGreaterThan(7.5);
    expect(hz).toBeLessThan(13.5);
  });

  it("blocks alpha when the eyes open wide, and under thought and sleep", () => {
    expect(alphaGain({ ...QUIET, lid: 1 })).toBeGreaterThan(alphaGain(QUIET));
    expect(alphaGain({ ...QUIET, lid: -0.28 })).toBe(0);
    expect(alphaGain({ ...QUIET, think: 1 })).toBe(0);
    expect(alphaGain({ ...QUIET, sleep: 1 })).toBe(0);
    const rest = new EegTrace(seeded(1));
    const wide = new EegTrace(seeded(1));
    run(rest, 3, QUIET);
    run(wide, 3, { ...QUIET, lid: -0.28 });
    expect(rms(wide, 300)).toBeLessThan(rms(rest, 300) * 0.25);
  });

  it("draws beta while thinking: faster and lower than alpha", () => {
    const rest = new EegTrace(seeded(1));
    const think = new EegTrace(seeded(1));
    run(rest, 3, QUIET);
    run(think, 3, { ...QUIET, think: 1 });
    expect(think.band).toBe("beta");
    expect(crossings(think, 300)).toBeGreaterThan(crossings(rest, 300) * 1.5);
    expect(rms(think, 300)).toBeLessThan(rms(rest, 300));
  });

  it("draws slow delta asleep, with a spindle now and then", () => {
    const e = new EegTrace(seeded(1));
    const bands = new Set<string>();
    for (let t = 0; t < 6; t += DT) {
      e.step(DT, { ...QUIET, sleep: 1, lid: 1 });
      bands.add(e.band);
    }
    expect(bands.has("delta")).toBe(true);
    expect(bands.has("sigma")).toBe(true);
    const rest = new EegTrace(seeded(1));
    run(rest, 3, QUIET);
    expect(rms(e, 300)).toBeGreaterThan(rms(rest, 300));
  });

  it("shows a blink as one big hump and a glance as a step that sags back", () => {
    const flat: EegInput = { ...QUIET, think: 0, lid: -0.4 };
    const e = new EegTrace(seeded(1));
    run(e, 0.5, flat);
    const before = rms(e, 30);
    run(e, 0.15, { ...flat, blink: 1 });
    expect(e.at(0)).toBeGreaterThan(EEG.blink * 0.7);
    run(e, 0.5, flat);
    expect(Math.abs(e.at(0))).toBeLessThan(before + 1);

    run(e, 0.05, { ...flat, lookX: 0.8 });
    const step = e.at(0);
    expect(step).toBeGreaterThan(EEG.gaze * 0.5);
    run(e, 3, { ...flat, lookX: 0.8 });
    expect(Math.abs(e.at(0))).toBeLessThan(step * 0.25);
  });

  it("fuzzes with the voice, louder for louder", () => {
    const base: EegInput = { ...QUIET, lid: -0.4 };
    const quiet = new EegTrace(seeded(1));
    const soft = new EegTrace(seeded(1));
    const loud = new EegTrace(seeded(1));
    run(quiet, 1, base);
    run(soft, 1, { ...base, voice: 0.3 });
    run(loud, 1, { ...base, voice: 0.9 });
    expect(rms(soft, 100)).toBeGreaterThan(rms(quiet, 100) * 2);
    expect(rms(loud, 100)).toBeGreaterThan(rms(soft, 100) * 2);
    expect(loud.band).toBe("emg");
  });

  it("stays inside the strip, holds a fixed length of paper, and replays from a seed", () => {
    const a = new EegTrace(seeded(9));
    const b = new EegTrace(seeded(9));
    const wild: EegInput = { sleep: 1, think: 1, lid: 1, blink: 1, lookX: 1, voice: 1 };
    for (let t = 0; t < 20; t += DT) {
      a.step(DT, wild);
      b.step(DT, wild);
    }
    expect(a.count).toBe(a.buf.length);
    expect(a.buf.length).toBe(Math.round(EEG.seconds * EEG.fs));
    for (let k = 0; k < a.count; k++) {
      expect(Math.abs(a.at(k))).toBeLessThanOrEqual(EEG.clip);
      expect(a.at(k)).toBe(b.at(k));
    }
    // A stalled tab does not come back and print a wall of trace.
    const before = a.total;
    a.step(30, wild);
    expect(a.total - before).toBeLessThanOrEqual(EEG.fs * 0.1 + 1);
  });
});

describe("specimen: it stops", () => {
  it("stops the paper and everything else when the budget is spent", () => {
    for (const mood of ["idle", "think", "sleep", "oops", "cheer", "listen"] as Mood[]) {
      const h = harness(mood);
      h.run(1);
      expect(h.sim.eeg.total).toBeGreaterThan(0);
      h.run(4.2);
      expect(h.anim.isSettled(), mood).toBe(true);
      expect(h.sim.moving(), mood).toBe(false);
      const total = h.sim.eeg.total;
      const len = h.sim.lengthMm;
      h.run(1);
      expect(h.sim.eeg.total, mood).toBe(total);
      // The figure is printed to a tenth; it must not turn over at rest.
      expect(h.sim.lengthMm, mood).toBeCloseTo(len, 1);
      expect(h.sim.splitMax).toBe(0);
      expect(h.sim.scan).toBe(-1);
      expect(h.sim.lockAlpha()).toBe(0);
    }
  });

  it("locks the reticle on a change of mood and lets go", () => {
    const h = harness("idle");
    h.run(3);
    expect(h.sim.lockAlpha()).toBe(0);
    h.anim.setMood("listen");
    h.run(0.4);
    expect(h.sim.lockAlpha()).toBeGreaterThan(0.9);
    expect(h.sim.moving()).toBe(true);
    h.run(LOCK_TOTAL);
    expect(h.sim.lockAlpha()).toBe(0);
    expect(h.sim.lockSpread()).toBe(0);
  });

  it("sweeps an x-ray once and is done inside the budget", () => {
    const h = harness("idle");
    h.run(1);
    h.anim.glint();
    h.sim.xray();
    h.step();
    expect(h.sim.scan).toBeGreaterThan(0);
    let last = 0;
    for (let t = 0; t < 0.8; t += DT) {
      h.step();
      expect(h.sim.scan).toBeGreaterThan(last);
      last = h.sim.scan;
    }
    h.run(0.6);
    expect(h.sim.scan).toBe(-1);
  });

  it("breaks into colour only while moving, never wider than the limit", () => {
    const h = harness("idle");
    h.run(3.2);
    expect(h.sim.splitMax).toBe(0);
    h.anim.setMood("cheer");
    let peak = 0;
    for (let t = 0; t < 0.6; t += DT) {
      h.step();
      peak = Math.max(peak, h.sim.splitMax);
      for (let j = 0; j < 7; j++) expect(Math.hypot(h.sim.split[j * 2], h.sim.split[j * 2 + 1])).toBeLessThanOrEqual(SPLIT.max + 1e-4);
    }
    expect(peak).toBeGreaterThan(1);
    h.run(5);
    expect(h.sim.splitMax).toBe(0);
    expect(h.sim.moving()).toBe(false);
  });

  it("under reduced motion is a still drawing: a printed strip, nothing travelling", () => {
    const h = harness("idle", { reduced: true });
    h.step();
    expect(h.sim.moving()).toBe(false);
    // The strip is printed whole, once, and does not scroll.
    const total = h.sim.eeg.total;
    expect(total).toBe(h.sim.eeg.buf.length);
    h.sim.xray();
    h.run(1);
    expect(h.sim.eeg.total).toBe(total);
    expect(h.sim.scan).toBe(-1);
    expect(h.sim.lockAlpha()).toBe(0);
    expect(h.sim.splitMax).toBe(0);
    expect(h.sim.moving()).toBe(false);
    // A new mood swaps the still: a new strip, still no motion.
    h.anim.setMood("sleep");
    h.step();
    expect(h.sim.eeg.total).toBe(total * 2);
    expect(h.sim.sleep).toBe(1);
    expect(h.sim.moving()).toBe(false);
  });

  it("replays exactly from a seed", () => {
    const a = harness("idle");
    const b = harness("idle");
    for (const h of [a, b]) {
      h.run(0.5);
      h.anim.setMood("think");
      h.run(1.5);
    }
    expect(a.sim.lengthMm).toBe(b.sim.lengthMm);
    expect(a.sim.eeg.total).toBe(b.sim.eeg.total);
    for (let k = 0; k < a.sim.eeg.count; k++) expect(a.sim.eeg.at(k)).toBe(b.sim.eeg.at(k));
    expect(a.sim.hot).toBeGreaterThan(0.5);
  });
});
