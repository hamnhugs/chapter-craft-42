import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { parseBody, parseDirection, parseLettering, readJson, oneEmoji, ACTS, STILL, SHAPES } from "@/lib/expression/score";
import { parseFlick, sample, shotAt } from "@/lib/expression/flick";
import { parsePath } from "@/lib/expression/flickPath";
import { fromTheLine, planAct } from "@/lib/expression/acts";
import { Membrane, PAD } from "@/lib/expression/membrane";
import { findPhrase } from "@/lib/expression/stageWords";
import { nextCut, useReveal } from "@/lib/expression/useReveal";
import { readLines, type Ask } from "@/lib/expression/crew";
import { oneFeel } from "@/lib/expression/reflex";
import { performances } from "@/lib/expression/store";
import { readable } from "@/lib/expression/palette";
import { stageReply } from "@/components/expression/ExpressionCrew";
import { StagedMarkdown } from "@/components/expression/StagedWords";
import { Conductor } from "@/lib/expression/conductor";
import { contrastRatio, hexToRgb, oklchToRgb, clampToSrgb } from "@/lib/oklch";

vi.mock("@/context/ThemeContext", () => ({ useTheme: () => ({ themeId: "aurora", face: null }) }));
vi.mock("@/hooks/useChatSettings", () => ({ useChatSettings: () => ({}) }));

describe("what a model is allowed to say", () => {
  it("reads JSON out of fences, chatter, loose keys and a cut-off answer", () => {
    expect(readJson('Sure!\n```json\n{"a":1,}\n```')).toEqual({ a: 1 });
    expect(readJson('{feel:"odd"}')).toEqual({ feel: "odd" });
    expect(readJson('{"shots":[{"ms":900,"cast":[{"worm":"awe"}]},{"ms":800,"ca')).toEqual({ shots: [{ ms: 900, cast: [{ worm: "awe" }] }] });
    expect(readJson("no idea")).toBeNull();
  });
  it("clamps every dial and refuses anything that is not a colour", () => {
    const d = parseDirection({ body: { like: "burst", spikes: 99 }, tint: "url(https://evil.example/x)", outline: "javascript:", energy: -4, sticker: "https://x.y", aside: "none", film: "  " })!;
    expect(d.body.spikes).toBe(1);
    expect(d).toMatchObject({ tint: null, outline: "solid", energy: 0, sticker: null, aside: null, film: null });
  });
  it("keeps one whole emoji", () => {
    expect(oneEmoji("🏴‍☠️🐋")).toBe("🏴‍☠️");
    expect(oneEmoji("whale")).toBeNull();
    expect(oneEmoji("3")).toBeNull();
  });
  it("an invented move always ends where the word is read", () => {
    const [w] = parseLettering({ words: [{ say: "gone", move: [[0, {}], [1, { x: 5, o: 0, s: 0 }]] }] }).words;
    expect(w.move!.at(-1)).toMatchObject({ t: 1, x: 0, y: 0, sx: 1, o: 1 });
  });
  it("takes lettering line by line while it streams", () => {
    const a = '{"say":"one","act":"pop"}\n{"say":"tw';
    expect(readLines(a, false).map((w) => w.say)).toEqual(["one"]);
    expect(readLines(a + 'o"}', true).map((w) => w.say)).toEqual(["one", "two"]);
  });
});

describe("films", () => {
  it("drops what it cannot draw and keeps the rest", () => {
    const f = parseFlick({ title: "x", shots: [{ ms: 99999, bg: "expression(1)", cast: [{ image: "https://evil" }, { circle: [1, 2, 3], keys: [[50, { x: 1e9 }], [0, { x: 0 }]] }] }, { cast: [] }] })!;
    expect(f.shots).toHaveLength(1);
    expect(f.shots[0].bg).toBe("paper");
    expect(f.shots[0].cast).toHaveLength(1);
    expect(f.shots[0].cast[0].keys.map((k) => k.t)).toEqual([0, 0.5]);
    expect(f.ms).toBeLessThanOrEqual(9000);
    expect(parseFlick({ shots: [] })).toBeNull();
  });
  it("runs each channel between the keys that mention it", () => {
    const keys = [{ t: 0, ease: "linear" as const, v: { x: 0, y: 5 } }, { t: 0.5, ease: "linear" as const, v: { y: 9 } }, { t: 1, ease: "linear" as const, v: { x: 10 } }];
    expect(sample(keys, "x", 0.5, 0)).toBe(5);
    expect(sample(keys, "y", 1, 0)).toBe(9);
    expect(sample(keys, "r", 0.3, 7)).toBe(7);
  });
  it("finds the shot", () => {
    const f = parseFlick({ shots: [{ ms: 1000, card: "One" }, { ms: 1000, card: "Two" }] })!;
    expect(shotAt(f, 1500).index).toBe(1);
    expect(shotAt(f, 99999).index).toBe(1);
  });
  it("reads paths a model writes, arcs and broken ends too", () => {
    expect(parsePath("M0 0h10v10H0z")[0]).toMatchObject({ closed: true });
    expect(parsePath("M0,0 A5 5 0 0 1 10 0")[0].pts.at(-1)).toMatchObject({ x: 10 });
    expect(() => parsePath("M0 0 C 1 2 3 L L 5")).not.toThrow();
  });
});

describe("the bubble", () => {
  const made = () => { const m = new Membrane(); m.size(400, 160, [24, 24, 24, 4]); return m; };
  const run = (m: Membrane, s: number) => { for (let i = 0; i < s * 60; i++) m.step(1 / 60); };
  it("comes to rest in every shape, and never leaves its box", () => {
    for (const s of Object.values(SHAPES)) {
      const m = made();
      m.aim({ ...STILL, ...s }); m.kick(200, 80, 15);
      for (let i = 0; i < 600; i++) { m.step(1 / 60); if (i % 20 === 0) expect(m.points().every((p) => p.x > 0 && p.x < 400 + PAD * 2 && p.y > 0 && p.y < 160 + PAD * 2)).toBe(true); }
      expect(m.settled()).toBe(true);
    }
  });
  it("hands back to the theme's own box when it is only a bubble", () => {
    const m = made();
    expect(m.plain()).toBe(true);
    m.kick(200, 80, 15); m.step(1 / 60);
    expect(m.plain()).toBe(false);
    run(m, 6);
    expect(m.plain()).toBe(true);
  });
  it("survives one long frame", () => { const m = made(); m.aim({ ...STILL, ...SHAPES.rage }); for (let i = 0; i < 50; i++) { m.kick(0, 0, 20); m.step(3); } expect(m.path()).not.toMatch(/NaN|Infinity/); });
  it("reads nothing into plain or broken text", () => { expect(oneFeel("The book is on the shelf.")).toBeNull(); expect(oneFeel("❌ That failed!!!")).toBeNull(); });
});

describe("words", () => {
  it("finds whole words, whatever the quotes and capitals", () => {
    expect(findPhrase("the whale's nose", "Whale\u2019s")).toBe(4);
    expect(findPhrase("nowhale whale", "whale")).toBe(8);
    expect(findPhrase("nothing", "whale")).toBe(-1);
  });
  it("never cuts a word in two as it reveals", () => { expect(nextCut("hello brave world", 0, 2)).toBe(5); expect(nextCut("hi", 0, 9)).toBe(2); });
  it("every act ends at the plain word and dims at most three times a second", () => {
    for (const a of ACTS) {
      const p = planAct(a, 8, 1, null), part = p.part(3), last = part.frames.at(-1)! as Record<string, unknown>;
      expect(last.opacity ?? 1, a).toBe(1);
      if (last.transform) expect(last.transform, a).toBe("translate(0em, 0em) rotate(0deg) skewX(0deg) scale(1, 1)");
      const o = part.frames.map((f) => Number((f as { opacity?: number }).opacity ?? 1));
      const dips = o.filter((v, i) => i && v < 0.6 && o[i - 1] >= 0.6).length;
      expect(dips / Math.max(1, part.ms / 1000), a).toBeLessThanOrEqual(3);
    }
  });
  it("a word already on the page never blinks out to make an entrance", () => {
    for (const a of ACTS) {
      const f = fromTheLine(planAct(a, 8, 1, null).part(2)).frames as { offset?: number; opacity?: number }[];
      expect(Number(f[0].opacity ?? 1), a).toBeGreaterThanOrEqual(0.9);
      const at = f.map((k) => k.offset).filter((x): x is number => typeof x === "number");
      expect(at, a).toEqual([...at].sort((x, y) => x - y));
    }
  });
  it("any colour a model picks is readable on any bubble", () => {
    const t = { accent: { l: 0.7, c: 0.2, h: 30 }, second: { l: 0.7, c: 0.1, h: 200 } };
    for (const g of [{ l: 0.99, c: 0, h: 0 }, { l: 0.92, c: 0.04, h: 90 }, { l: 0.26, c: 0.05, h: 280 }, { l: 0.1, c: 0, h: 0 }])
      for (const c of ["gold", "blood", "sky", "accent", "#000000", "#ffffff", "#777777"]) {
        const got = readable(c, g, t);
        if (got) expect(contrastRatio(hexToRgb(got)!, oklchToRgb(clampToSrgb(g))), `${c} on ${g.l}`).toBeGreaterThanOrEqual(4.5);
      }
  });
});

describe("the reveal", () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); });
  const long = "The enormous whale sang all night long. ".repeat(200);
  const mount = async (first: { text: string; writing: boolean; on: boolean }) => {
    let out = { shown: "", arriving: false };
    const Probe = (p: typeof first) => { out = useReveal(p.text, p.writing, p.on, []); return null; };
    const root = createRoot(document.createElement("div"));
    const show = (p: typeof first) => act(async () => { root.render(<Probe {...p} />); });
    const pass = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });
    await show(first);
    return { show, pass, get: () => out };
  };
  it("gives the whole reply at once when it is calmed half way, and keeps it", async () => {
    const r = await mount({ text: long, writing: true, on: true });
    await r.pass(120);
    expect(r.get().shown.length).toBeLessThan(long.length);
    await r.show({ text: long, writing: true, on: false });
    expect(r.get()).toEqual({ shown: long, arriving: false });
    await r.show({ text: long + "End.", writing: false, on: false }); await r.pass(3000);
    expect(r.get().shown).toBe(long + "End.");
    await r.show({ text: long + "End.", writing: false, on: true }); await r.pass(3000);
    expect(r.get().shown).toBe(long + "End.");
  });
  it("is never long behind a reply that came all at once", async () => {
    const r = await mount({ text: "The", writing: true, on: true });
    await r.show({ text: long, writing: false, on: true });
    await r.pass(900);
    expect(r.get().shown).toBe(long);
    await r.pass(900);
    expect(r.get().arriving).toBe(false);
  });
});

describe("one conductor", () => {
  it("plays a word once, even when React builds it again", async () => {
    vi.useFakeTimers();
    const c = new Conductor(true), play = vi.fn(() => 100), el = document.createElement("span");
    document.body.append(el); el.getBoundingClientRect = () => ({ height: 10, bottom: 50, top: 40 }) as DOMRect;
    const off = c.add({ el, text: "whale", key: "whale#1", done: false, play });
    await vi.advanceTimersByTimeAsync(500); off();
    c.add({ el, text: "whale", key: "whale#1", done: false, play });
    await vi.advanceTimersByTimeAsync(3000);
    expect(play).toHaveBeenCalledTimes(1);
    c.showing("a **loud whale** swam"); await vi.advanceTimersByTimeAsync(400);
    expect(c.read("loud whale")).toBe(true); expect(c.read("shark")).toBe(false);
    c.stop(); vi.useRealTimers();
  });
});

describe("the reply itself", () => {
  const md = "The **loud whale** swam.\n\n- one `whale` in code\n- a [whale link](https://a.b)\n\n| whale | x |\n|---|---|\n| 1 | 2 |\n\nAnother whale, a third whale.";
  const show = (words: unknown[], arriving: boolean) => { const d = document.createElement("div"); d.innerHTML = renderToStaticMarkup(<StagedMarkdown words={parseLettering({ words }).words} conductor={new Conductor(false)} arriving={arriving} move energy={1} ground={null}>{md}</StagedMarkdown>); return d; };
  it("says exactly the same words however it is staged", () => {
    const plain = show([], false).textContent;
    for (const arriving of [false, true]) {
      const c = show([{ say: "loud whale swam", act: "slam" }, { say: "WHALE", nth: 2, act: "drop" }, { say: "not in the reply", act: "pop" }, { say: "third whale.", mark: "circle", voice: "spooky", size: 9 }], arriving);
      expect(c.textContent).toBe(plain);
      expect(c.querySelectorAll(".xw").length).toBeGreaterThanOrEqual(3);
      expect(c.querySelector("code .xw, a .xw, table .xw")).toBeNull();
    }
  });
});

describe("the crew at work", () => {
  beforeEach(() => performances.clear());
  const settle = () => new Promise((r) => setTimeout(r, 0));
  const long = "Whales are loud. They really are very loud indeed, louder than you would think from the look of them. " + "Nobody told Melville. ".repeat(12);
  it("stages a reply once, in parts, and draws the film the Director asked for", async () => {
    const jobs: string[] = [];
    const ask: Ask = async ({ system, user, onText }) => {
      const who = /You are the (\w+)/.exec(system)![1];
      jobs.push(who);
      if (who === "Letterer") { const t = `{"say":"${/Melville/.test(user) ? "Melville" : "loud"}","act":"pop"}\n`; onText?.(t); return t; }
      if (who === "Director") return '{"feel":"glee","body":"burst","react":"🤯","film":"a whale shouts"}';
      return '{"title":"Shout","shots":[{"ms":900,"cast":[{"worm":"shock"}]}]}';
    };
    let reply = long.slice(0, 115);
    const step = stageReply(ask, () => ({ asked: "how loud?", reply, past: [], setting: "" }), "m1", "u1", new AbortController());
    step(false); step(false); await settle();
    expect(jobs).toEqual(["Letterer"]);
    reply = long; step(false); await settle(); await settle();
    step(true); step(true); await settle(); await settle();
    expect(jobs.filter((j) => j === "Director")).toHaveLength(1);
    expect(jobs.filter((j) => j === "Letterer")).toHaveLength(2);
    const p = performances.get("m1");
    expect(p.flick?.title).toBe("Shout");
    expect(p.drawing).toBe(false);
    expect(p.words.map((w) => w.say)).toEqual(["loud", "Melville"]);
    expect(performances.get("u1").react).toBe("🤯");
  });
  it("writes nothing down after the chat is cleared", async () => {
    let answer: (s: string) => void = () => {};
    const ctl = new AbortController();
    const step = stageReply(({ system }) => new Promise((r) => { if (system.includes("You are the Director")) answer = r; }), () => ({ asked: "", reply: long, past: [], setting: "" }), "m3", undefined, ctl);
    step(true); await settle();
    ctl.abort(); performances.clear();
    answer('{"feel":"glee","aside":"secret"}'); await settle(); await settle();
    expect(performances.get("m3").direction).toBeNull();
  });
  it("leaves a plain reply when every model fails", async () => {
    const step = stageReply(async () => { throw new Error("402"); }, () => ({ asked: "", reply: long, past: [], setting: "" }), "m2", undefined, new AbortController());
    step(true); await settle(); await settle();
    expect(performances.get("m2")).toMatchObject({ direction: null, words: [], drawing: false });
  });
});
