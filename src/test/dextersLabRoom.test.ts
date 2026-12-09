/**
 * Dexter's Lab — the room (MEASUREMENT). The reticle lies over the app, so
 * its promises are about staying out of the way: it never frames the whole
 * page, its readout never sits on the thing it measures or off the window,
 * the readout is legible on its plate in both of the room's inks, and a
 * spark never grows past the fingertip.
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import {
  CHIP_GAP, CHIP_H, chipWidth, FOCUS_PAD, lockable, PAD, partTag, placeChip, READOUT, readout,
  reticleBox, reticleRadius, rulerMarks, sparkBolts, steady, TOO_FAST,
} from "@/components/themes/dextersLabRoomModel";
import { contrast } from "@/components/themes/DextersLabSignal";

const css = readFileSync(resolve(__dirname, "../styles/themes/dexters-lab-room.css"), "utf8");
const VIEWS = [
  { width: 956, height: 506 },
  { width: 476, height: 506 },
  { width: 360, height: 740 },
];

describe("what the reticle calls things", () => {
  it("names parts by role first, then by element", () => {
    expect(partTag({ tag: "BUTTON" })).toBe("BTN");
    expect(partTag({ tag: "BUTTON", role: "tab" })).toBe("TAB");
    expect(partTag({ tag: "BUTTON", role: "switch" })).toBe("SW");
    expect(partTag({ tag: "DIV", deckCard: true, role: "button" })).toBe("CARD");
    expect(partTag({ tag: "A" })).toBe("LINK");
    expect(partTag({ tag: "TEXTAREA" })).toBe("INPUT");
    expect(partTag({ tag: "INPUT", type: "search" })).toBe("INPUT");
    expect(partTag({ tag: "INPUT", type: "checkbox" })).toBe("CHK");
    expect(partTag({ tag: "INPUT", type: "range" })).toBe("DIAL");
    expect(partTag({ tag: "SELECT" })).toBe("SEL");
  });

  it("reads sizes out in whole pixels", () => {
    expect(readout("BTN", { width: 141.6, height: 44.2 })).toBe("BTN 142×44");
  });
});

describe("what it will lock on to", () => {
  const vp = VIEWS[0];
  it("takes ordinary controls", () => {
    expect(lockable({ left: 700, top: 70, width: 138, height: 48 }, vp)).toBe(true);
    expect(lockable({ left: 24, top: 68, width: 672, height: 51 }, vp)).toBe(true);
  });
  it("refuses specks, things off screen, and things that are the page", () => {
    expect(lockable({ left: 10, top: 10, width: 8, height: 30 }, vp)).toBe(false);
    expect(lockable({ left: 10, top: 600, width: 80, height: 30 }, vp)).toBe(false);
    expect(lockable({ left: -200, top: 10, width: 80, height: 30 }, vp)).toBe(false);
    expect(lockable({ left: 0, top: 46, width: 956, height: 410 }, vp)).toBe(false);
  });
  it("waits for the hand to slow", () => {
    expect(steady(0)).toBe(true);
    expect(steady(TOO_FAST)).toBe(true);
    expect(steady(TOO_FAST + 1)).toBe(false);
  });
});

describe("the brackets", () => {
  const el = { left: 100, top: 100, width: 140, height: 44 };
  it("stand outside the box, further out round a focus ring", () => {
    const r = reticleBox(el);
    expect(r).toEqual({ left: 100 - PAD, top: 100 - PAD, width: 140 + PAD * 2, height: 44 + PAD * 2 });
    expect(reticleBox(el, FOCUS_PAD).left).toBeLessThan(r.left);
    // The focus ring is 2px at 2px offset with a 4px halo: 8px in all.
    expect(FOCUS_PAD).toBeGreaterThan(8);
  });
  it("follow the element's corners without folding over on a pill", () => {
    expect(reticleRadius(8, el)).toBe(8 + PAD);
    expect(reticleRadius(0, el)).toBe(PAD);
    expect(reticleRadius(9999, el)).toBe((44 + PAD * 2) / 2);
  });
});

describe("the readout chip", () => {
  const boxes = (vp: { width: number; height: number }) => [
    { left: 20, top: 60, width: 120, height: 44 },                               // top left
    { left: vp.width - 50, top: 60, width: 44, height: 44 },                     // top right corner
    { left: vp.width / 2 - 60, top: vp.height - 52, width: 120, height: 48 },    // in the dock
    { left: 4, top: vp.height - 30, width: vp.width - 8, height: 28 },           // wide, at the very bottom
    { left: 12, top: 4, width: vp.width - 24, height: vp.height * 0.5 },         // tall, from the top
  ];

  it("stays inside the window and off the box it measures, at every size", () => {
    for (const vp of VIEWS) {
      for (const el of boxes(vp)) {
        const ret = reticleBox(el);
        const chip = { width: chipWidth("INPUT 1234×567"), height: CHIP_H };
        const at = placeChip(ret, chip, vp);
        const left = ret.left + at.x;
        const top = ret.top + at.y;
        expect(left).toBeGreaterThanOrEqual(0);
        expect(left + chip.width).toBeLessThanOrEqual(vp.width);
        expect(top).toBeGreaterThanOrEqual(0);
        expect(top + chip.height).toBeLessThanOrEqual(vp.height);
        expect(at.side).not.toBe("inside");
        if (at.side === "below") expect(top).toBeGreaterThanOrEqual(el.top + el.height + PAD);
        if (at.side === "above") expect(top + chip.height).toBeLessThanOrEqual(el.top - PAD);
      }
    }
  });

  it("goes under by preference, over when there is no room, and inside only as a last resort", () => {
    const vp = VIEWS[0];
    const chip = { width: 60, height: CHIP_H };
    expect(placeChip(reticleBox({ left: 100, top: 100, width: 100, height: 40 }), chip, vp).side).toBe("below");
    expect(placeChip(reticleBox({ left: 100, top: vp.height - 50, width: 100, height: 46 }), chip, vp).side).toBe("above");
    expect(placeChip({ left: 100, top: 2, width: 100, height: vp.height - 4 }, chip, vp).side).toBe("inside");
    expect(placeChip(reticleBox({ left: 100, top: 100, width: 100, height: 40 }), chip, vp).y).toBe(40 + PAD * 2 + CHIP_GAP);
  });

  it("is legible on its plate, calm and hot", () => {
    expect(contrast(READOUT.calm, READOUT.chip)).toBeGreaterThanOrEqual(7);
    expect(contrast(READOUT.hot, READOUT.chip)).toBeGreaterThanOrEqual(4.5);
  });

  it("is painted in the colours the model promises", () => {
    expect(css).toContain(`--dlr-c: ${READOUT.calm}`);
    expect(css).toContain(`--dlr-c: ${READOUT.hot}`);
    expect(css).toMatch(new RegExp(`\\.dlr-chip \\{[^}]*background: ${READOUT.chip}`));
    expect(css).toMatch(new RegExp(`\\.dlr-chip \\{[^}]*height: ${CHIP_H}px`));
  });
});

describe("the spark", () => {
  it("throws the same arc for the same seed, and a different one for the next", () => {
    expect(sparkBolts(7)).toEqual(sparkBolts(7));
    expect(sparkBolts(7)).not.toEqual(sparkBolts(8));
  });
  it("starts at the press and never leaves the fingertip", () => {
    for (let seed = 1; seed < 60; seed++) {
      const bolts = sparkBolts(seed * 2654435761, 26, 3);
      expect(bolts).toHaveLength(3);
      for (const b of bolts) {
        const pts = b.split(" ").map((p) => p.split(",").map(Number));
        expect(pts[0]).toEqual([0, 0]);
        // Inside the 64px box the SVG is given, with room for the glow.
        for (const [x, y] of pts) expect(Math.hypot(x, y)).toBeLessThanOrEqual(30);
      }
    }
  });
});

describe("the rulers", () => {
  it("number every hundred", () => {
    expect(rulerMarks(350)).toEqual([100, 200, 300]);
  });
});

describe("the room keeps the rules every room keeps", () => {
  it("uses no blend modes and animates nothing on :root", () => {
    expect(css).not.toMatch(/mix-blend-mode|background-blend-mode/);
    expect(css).not.toMatch(/:root(\[[^\]]*\])?\s*\{[^}]*animation/);
  });
  it("stands down for reduced motion and over the reader", () => {
    expect(css).toMatch(/prefers-reduced-motion: reduce/);
    expect(css).toMatch(/:root:has\(\[data-reader-bar\]\) \.dlr-ruler \{ display: none/);
  });
});
