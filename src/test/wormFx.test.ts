import { describe, expect, it } from "vitest";
import { poseWorm, REST_PARAMS, VIEW_H, VIEW_W } from "@/lib/sprite/wormGeometry";
import { WormAnimator } from "@/lib/sprite/wormAnimator";
import { FX_H, FX_PAD, FX_W, HeadTracker, beadsOf, curl2, mouthOf, noise2, seeded, tipsOf } from "@/lib/sprite/wormFx";
import { WORM_FX } from "@/lib/sprite/fx";
import { THEMES } from "@/lib/themes";

/**
 * The plumbing every theme's worm effect stands on (docs/worm-effects).
 */
describe("worm effects: the shared parts", () => {
  it("has an effect for every theme, and no effect for a theme that is not there", () => {
    expect(Object.keys(WORM_FX).sort()).toEqual(THEMES.map((t) => t.id).sort());
  });

  it("gives the canvases room up and left, and none below the floor", () => {
    expect(FX_PAD.bottom).toBe(0);
    expect(FX_W).toBe(FX_PAD.left + VIEW_W + FX_PAD.right);
    expect(FX_H).toBe(FX_PAD.top + VIEW_H);
  });

  it("finds six beads, tail first, and two feeler tips", () => {
    const pose = poseWorm(REST_PARAMS);
    const beads = beadsOf(pose);
    expect(beads).toHaveLength(6);
    // Tail is at the floor, neck is higher up the screen.
    expect(beads[0].y).toBeGreaterThan(beads[5].y);
    expect(tipsOf(pose)).toHaveLength(2);
  });

  it("puts the mouth on the face and sends breath toward the open side", () => {
    const pose = poseWorm(REST_PARAMS);
    const m = mouthOf(pose);
    expect(Math.hypot(m.at.x - pose.head.p.x, m.at.y - pose.head.p.y)).toBeLessThan(pose.head.r);
    expect(m.out.x).toBeLessThan(0);
    expect(Math.hypot(m.out.x, m.out.y)).toBeCloseTo(1, 5);
  });

  it("noise is smooth, bounded and repeatable", () => {
    for (let i = 0; i < 200; i++) {
      const v = noise2(i * 0.37, i * 0.11);
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThanOrEqual(1);
    }
    expect(noise2(3.2, 9.1)).toBe(noise2(3.2, 9.1));
    expect(Math.abs(noise2(3.2, 9.1) - noise2(3.21, 9.1))).toBeLessThan(0.05);
  });

  it("curl noise has next to no divergence, so what it carries does not bunch up", () => {
    const h = 0.01;
    for (const [x, y] of [[1.3, 2.7], [8.1, 0.4], [20.5, 13.2]]) {
      const div = (curl2(x + h, y).x - curl2(x - h, y).x) / (2 * h) + (curl2(x, y + h).y - curl2(x, y - h).y) / (2 * h);
      // Exactly zero only in the limit; small beside the field's own gradients (~1).
      expect(Math.abs(div)).toBeLessThan(0.25);
    }
  });

  it("a seeded generator replays", () => {
    const a = seeded(5);
    const b = seeded(5);
    for (let i = 0; i < 20; i++) expect(a()).toBe(b());
  });

  it("measures the head's speed, and reads zero from a still worm", () => {
    const t = new HeadTracker();
    const a = new WormAnimator({ rng: seeded(1), mood: "idle" });
    for (let i = 0; i < 30; i++) t.update(poseWorm(a.step(16.67)), 1 / 60);
    a.pop(1);
    let peak = 0;
    for (let i = 0; i < 30; i++) {
      t.update(poseWorm(a.step(16.67)), 1 / 60);
      peak = Math.max(peak, t.speed);
    }
    expect(peak).toBeGreaterThan(10);
    for (let i = 0; i < 600; i++) t.update(poseWorm(a.step(16.67)), 1 / 60);
    expect(t.speed).toBeLessThan(0.01);
  });
});

describe("worm animator: what effects read", () => {
  it("reports the voice only while speaking", () => {
    const a = new WormAnimator({ rng: seeded(2), mood: "idle" });
    a.setVoice(0.9);
    for (let i = 0; i < 10; i++) a.step(16.67);
    expect(a.signals.voice).toBe(0);
    a.setMood("speak");
    for (let i = 0; i < 10; i++) {
      a.setVoice(0.9);
      a.step(16.67);
    }
    expect(a.signals.voice).toBeGreaterThan(0.5);
  });

  it("breathes in and out while alive, and holds its breath once the budget is spent", () => {
    const a = new WormAnimator({ rng: seeded(3), mood: "idle" });
    let lo = 1;
    let hi = 0;
    for (let i = 0; i < 180; i++) {
      a.step(16.67);
      lo = Math.min(lo, a.signals.breath);
      hi = Math.max(hi, a.signals.breath);
    }
    expect(hi - lo).toBeGreaterThan(0.5);
    for (let i = 0; i < 400; i++) a.step(16.67);
    expect(a.signals.alive).toBe(0);
    expect(a.signals.breath).toBe(0);
    expect(a.isSettled()).toBe(true);
  });

  it("is silent under reduced motion", () => {
    const a = new WormAnimator({ rng: seeded(4), mood: "think", reduced: true });
    for (let i = 0; i < 60; i++) a.step(16.67);
    expect(a.signals.alive).toBe(0);
    expect(a.signals.breath).toBe(0);
    expect(a.signals.think).toBe(0);
  });
});
