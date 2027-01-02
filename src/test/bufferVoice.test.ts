/* eslint-disable @typescript-eslint/no-explicit-any */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// A pretend Web Audio: enough to run the player's clock and its end.
let clock = 0;
const sources: any[] = [];
class FakeCtx {
  state = "running";
  sampleRate = 48000;
  destination = {};
  get currentTime() { return clock; }
  resume() { return Promise.resolve(); }
  createGain() { return { gain: { value: 1, cancelScheduledValues() {}, setValueAtTime() {}, linearRampToValueAtTime() {} }, connect() {}, disconnect() {} }; }
  createAnalyser() { return { fftSize: 1024, frequencyBinCount: 512, smoothingTimeConstant: 0, connect() {}, getByteTimeDomainData() {}, getByteFrequencyData() {} }; }
  createBufferSource() {
    const s: any = { playbackRate: { value: 1 }, connect() {}, disconnect() {}, stop: vi.fn(), onended: null, start: vi.fn((_: number, off: number) => { s.startedFrom = off; }) };
    sources.push(s);
    return s;
  }
  decodeAudioData() { return Promise.resolve({ duration: 3 }); }
}

beforeEach(() => {
  clock = 0;
  sources.length = 0;
  (globalThis as any).AudioContext = FakeCtx;
  vi.stubGlobal("fetch", vi.fn(() => Promise.resolve({ arrayBuffer: () => Promise.resolve(new ArrayBuffer(8)) })));
});
afterEach(() => { vi.unstubAllGlobals(); vi.resetModules(); });

describe("BufferVoice", () => {
  it("plays a clip, pauses where it was, resumes from there and ends", async () => {
    const { BufferVoice } = await import("@/lib/bufferVoice");
    const v = new BufferVoice();
    const meta = vi.fn();
    const ended = vi.fn();
    v.onloadedmetadata = meta;
    v.onended = ended;
    v.src = "blob:one";
    await v.play();
    expect(meta).toHaveBeenCalled();
    expect(v.duration).toBe(3);
    expect(v.paused).toBe(false);
    clock = 1.5;
    v.pause();
    expect(v.paused).toBe(true);
    expect(v.currentTime).toBeCloseTo(1.5);
    await v.play();
    expect(sources[1].startedFrom).toBeCloseTo(1.5);
    sources[1].onended();
    expect(ended).toHaveBeenCalledTimes(1);
    expect(v.ended).toBe(true);
  });

  it("a new clip stops the old one without calling it ended", async () => {
    const { BufferVoice } = await import("@/lib/bufferVoice");
    const v = new BufferVoice();
    const ended = vi.fn();
    v.onended = ended;
    v.src = "blob:one";
    await v.play();
    v.src = "blob:two";
    expect(sources[0].stop).toHaveBeenCalled();
    expect(ended).not.toHaveBeenCalled();
    expect(v.paused).toBe(true);
  });

  it("a clip that won't decode reports an error, like an element", async () => {
    const { BufferVoice } = await import("@/lib/bufferVoice");
    (FakeCtx.prototype as any).decodeAudioData = () => Promise.reject(new Error("bad"));
    const v = new BufferVoice();
    const err = vi.fn();
    v.onerror = err;
    v.src = "blob:bad";
    await v.play();
    expect(err).toHaveBeenCalled();
    expect(v.paused).toBe(true);
    (FakeCtx.prototype as any).decodeAudioData = () => Promise.resolve({ duration: 3 });
  });
});
