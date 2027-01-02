import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { backAndForth, createGate, isBackCommand, whoIs, whoSpoke } from "@/lib/whoSpoke";
import { voicePrefs } from "@/lib/voicePrefs";

const ME = { score: 0.62, seconds: 2.5, db: -25, myDb: -26 };
const FRIEND = { score: 0.08, seconds: 2, db: -30, myDb: -26 };
const CROWD = { score: 0.05, seconds: 3, db: -48, myDb: -26 };
const SHORT = { score: 0.2, seconds: 0.6, db: -26, myDb: -26 };
const on = { paused: false, autoPause: true };

describe("whose voice", () => {
  it("is sure of long speech, and says so when it is not", () => {
    expect(whoIs(0.6, 2)).toBe("me");
    expect(whoIs(0.1, 2)).toBe("other");
    expect(whoIs(0.28, 2)).toBe("unsure");
    expect(whoIs(0.05, 0.6)).toBe("unsure"); // a "yes" says too little
    expect(whoIs(undefined, 5)).toBe("unsure");
  });
  it("answers them and nobody else", () => {
    const g = createGate();
    expect(g.hear("what happens next", ME, 0, on).admit).toBe(true);
    expect(g.hear("is this seat taken", FRIEND, 20_000, on)).toMatchObject({ admit: false, near: true });
    expect(g.hear("two lattes please", CROWD, 40_000, on)).toMatchObject({ admit: false, near: false });
  });
  it("a short word is theirs, unless someone else has just been talking", () => {
    const g = createGate();
    expect(g.hear("yes", SHORT, 0, on).admit).toBe(true);
    g.hear("is this seat taken", FRIEND, 1000, on);
    expect(g.hear("yes", SHORT, 3000, on).admit).toBe(false);
    expect(g.hear("yes", SHORT, 30_000, on).admit).toBe(true);
  });
  it("anyone can stop it", () => {
    expect(createGate().hear("stop hands-free", FRIEND, 0, { paused: true, autoPause: true }).admit).toBe(true);
  });
  it("the phone goes into a pocket: near is measured from how they sound now", () => {
    const g = createGate();
    for (let i = 0; i < 12; i++) g.hear("read on please", { ...ME, db: -45 }, i * 60_000, on);
    expect(g.hear("excuse me", { ...FRIEND, db: -48 }, 720_000, on).near).toBe(true);
  });
});

describe("talking with someone", () => {
  const t = (s: string, gap = 3000) => [...s].map((c, i) => ({ who: c === "m" ? "me" as const : "near" as const, at: i * gap }));
  it("back and forth is a conversation; a remark from the next table is not", () => {
    expect(backAndForth(t("mnmn"))).toBe(true);
    expect(backAndForth(t("nmnm"))).toBe(true);
    expect(backAndForth(t("mnnmn"))).toBe(true);
    expect(backAndForth(t("mnm"))).toBe(false);
    expect(backAndForth(t("nnmn"))).toBe(false);
    expect(backAndForth(t("mnmn", 12_000))).toBe(false); // nobody answers that slowly
  });
  it("pauses, then hears only 'I'm back', and only from them", () => {
    const g = createGate();
    g.hear("hi how are you", ME, 0, on);
    g.hear("good and you", FRIEND, 2500, on);
    expect(g.hear("great did you get the tickets", ME, 5000, on).act).toBeUndefined();
    expect(g.hear("yes for friday", FRIEND, 8000, on).act).toBe("pause");
    const p = { paused: true, autoPause: true };
    expect(g.hear("perfect see you then", ME, 11_000, p)).toMatchObject({ admit: false });
    expect(g.hear("I'm back", FRIEND, 12_000, p).act).toBeUndefined();
    expect(g.hear("Okay BookWorm, I'm back.", ME, 14_000, p)).toMatchObject({ admit: false, act: "resume" });
  });
  it("a crowd across the room never pauses it", () => {
    const g = createGate();
    for (let i = 0; i < 10; i++) expect(g.hear("x y z", i % 2 ? CROWD : ME, i * 2000, on).act).toBeUndefined();
  });
  it("a reply heard to the end starts the count again", () => {
    const g = createGate();
    g.hear("one two", FRIEND, 0, on); g.hear("what is this chapter about", ME, 2000, on); g.hear("three four", FRIEND, 4000, on);
    g.answered();
    expect(g.hear("and who wrote it", ME, 9000, on)).toMatchObject({ admit: true });
  });
  it("switched off: it leaves people out but never pauses by itself", () => {
    const g = createGate();
    for (let i = 0; i < 10; i++) expect(g.hear("x y z", i % 2 ? FRIEND : ME, i * 2000, { paused: false, autoPause: false }).act).toBeUndefined();
  });
  it("knows the ways to say it", () => {
    for (const s of ["I'm back", "okay bookworm", "Keep going.", "Hey Book Worm, carry on", "OK, where were we?", "resume please"]) expect(isBackCommand(s), s).toBe(true);
    for (const s of ["I'm back at the hotel", "okay", "keep going until chapter four", "", "so anyway"]) expect(isBackCommand(s), s).toBe(false);
  });
});

describe("the gate the app's words pass", () => {
  beforeEach(() => { vi.useFakeTimers(); localStorage.clear(); voicePrefs.set("onlyMe", true); whoSpoke.fresh(true); });
  afterEach(() => { whoSpoke.fresh(false); vi.useRealTimers(); });
  it("an app that was never taught a voice lets everything through", () => {
    expect(whoSpoke.admit("hello there", undefined)).toBe(true);
    expect(whoSpoke.admit("hello there", { seconds: 2, db: -20 })).toBe(true);
  });
  it("switched off in Settings, it answers anyone", () => {
    voicePrefs.set("onlyMe", false);
    expect(whoSpoke.admit("hello there", FRIEND)).toBe(true);
  });
  it("dictation takes every word: it is not hands-free", () => {
    whoSpoke.fresh(false);
    expect(whoSpoke.admit("hello there", FRIEND)).toBe(true);
  });
  it("shows what it left out for a moment, and gives it back", () => {
    expect(whoSpoke.admit("read me the last page", FRIEND)).toBe(false);
    expect(whoSpoke.get().ignored?.text).toBe("read me the last page");
    expect(whoSpoke.takeIgnored()).toBe("read me the last page");
    whoSpoke.admit("read me the last page", FRIEND);
    vi.advanceTimersByTime(13_000);
    expect(whoSpoke.get().ignored).toBeNull();
    whoSpoke.admit("two lattes", CROWD);
    expect(whoSpoke.get().ignored).toBeNull(); // the room is not worth a word
  });
});
