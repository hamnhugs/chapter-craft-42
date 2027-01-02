import { beforeEach, describe, expect, it, vi } from "vitest";

const sent: Array<Record<string, unknown>> = [];
const port = { postMessage: (s: string) => { sent.push(JSON.parse(s)); }, onmessage: null as ((e: { data: string }) => void) | null };
(window as unknown as { BookwormNative: typeof port }).BookwormNative = port;
const shell = await import("@/lib/nativeShell");
const app = (msg: object) => port.onmessage!({ data: JSON.stringify(msg) });

describe("the app in front, or not", () => {
  it("counts as hidden while another app is in front, and says so once", () => {
    const seen = vi.fn(() => document.visibilityState);
    document.addEventListener("visibilitychange", seen);
    expect(document.hidden).toBe(false);
    app({ type: "front", on: false });
    app({ type: "front", on: false });
    expect(document.hidden).toBe(true);
    expect(seen.mock.results.map((r) => r.value)).toEqual(["hidden"]);
    app({ type: "front", on: true });
    expect(document.hidden).toBe(false);
    expect(seen.mock.results.map((r) => r.value)).toEqual(["hidden", "visible"]);
    document.removeEventListener("visibilitychange", seen);
  });
});

describe("telling the app a voice is reading", () => {
  beforeEach(() => { vi.useFakeTimers(); sent.length = 0; });
  const said = () => sent.filter((m) => m.type === "speaking").map((m) => m.on);

  it("starts at once, and a gap between two sentences is not the end", () => {
    shell.nativeSpeaking(true);
    shell.nativeSpeaking(false);
    vi.advanceTimersByTime(1_000);
    shell.nativeSpeaking(true);
    vi.advanceTimersByTime(10_000);
    expect(said()).toEqual([true]);
    shell.nativeSpeaking(false);
    vi.advanceTimersByTime(3_100);
    expect(said()).toEqual([true, false]);
  });
});
