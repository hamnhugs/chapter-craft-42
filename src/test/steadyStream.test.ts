import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { steadyStream, StalledError, within } from "@/lib/providers/steadyStream";
import { ProviderError } from "@/lib/providers/types";

const never = (signal: AbortSignal) => new Promise<never>((_, x) => signal.addEventListener("abort", () => x(new DOMException("a", "AbortError"))));
async function* hang(signal: AbortSignal) { await never(signal); yield "x"; }
async function* ok() { yield "a"; yield "b"; }
const read = async (s: AsyncIterable<string>) => { const out: string[] = []; for await (const x of s) out.push(x); return out; };

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe("steadyStream", () => {
  it("a request that never answers is stopped and sent once more", async () => {
    const signals: AbortSignal[] = [];
    const p = read(steadyStream((s) => { signals.push(s); return signals.length === 1 ? hang(s) : ok(); }, { idleMs: 1000 }));
    await vi.advanceTimersByTimeAsync(1100);
    expect(await p).toEqual(["a", "b"]);
    expect(signals[0].aborted).toBe(true);
  });

  it("and gives up after that", async () => {
    let n = 0;
    const p = read(steadyStream((s) => { n++; return hang(s); }, { idleMs: 1000 })).catch((e) => e);
    await vi.advanceTimersByTimeAsync(5000);
    expect(await p).toBeInstanceOf(StalledError);
    expect(n).toBe(2);
  });

  it("a lost connection is tried again; a refusal is not", async () => {
    let n = 0;
    const flaky = read(steadyStream(() => { if (n++ === 0) throw new TypeError("Failed to fetch"); return ok(); }, { idleMs: 1000 }));
    await vi.advanceTimersByTimeAsync(1000);
    expect(await flaky).toEqual(["a", "b"]);
    let m = 0;
    await expect(read(steadyStream(() => { m++; throw new ProviderError("openrouter", "credits", 402, "no money"); }, { idleMs: 1000 }))).rejects.toThrow("no money");
    expect(m).toBe(1);
  });

  it("never repeats a reply that had begun", async () => {
    let n = 0;
    async function* half(s: AbortSignal) { yield "a"; await never(s); }
    const p = read(steadyStream((s) => { n++; return half(s); }, { idleMs: 1000 })).catch((e) => e);
    await vi.advanceTimersByTimeAsync(3000);
    expect(await p).toBeInstanceOf(StalledError);
    expect(n).toBe(1);
  });

  it("Stop stops it at once, and walking away ends the request", async () => {
    const c = new AbortController();
    const p = read(steadyStream(hang, { idleMs: 60_000, signal: c.signal })).catch((e) => e);
    await vi.advanceTimersByTimeAsync(10);
    c.abort();
    expect((await p).name).toBe("AbortError");
    let inner!: AbortSignal;
    const s = steadyStream((x) => { inner = x; return ok(); }, { idleMs: 1000 });
    await s.next(); await s.return();
    expect(inner.aborted).toBe(true);
  });

  it("within: late, stopped, and in time", async () => {
    const late = within<any>(new Promise(() => {}), 100, undefined, "too slow").catch((e) => e);
    await vi.advanceTimersByTimeAsync(150);
    expect((await late).message).toBe("too slow");
    const c = new AbortController();
    const cut = within<any>(new Promise(() => {}), 100, c.signal, "x").catch((e) => e);
    c.abort();
    expect((await cut).name).toBe("AbortError");
    expect(await within(Promise.resolve(1), 100, undefined, "x")).toBe(1);
  });
});
