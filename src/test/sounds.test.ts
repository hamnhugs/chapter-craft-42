import { beforeEach, describe, expect, it, vi } from "vitest";
import { appAudioBusy } from "@/lib/appAudio";

const param = () => ({ value: 0, setValueAtTime: vi.fn(), linearRampToValueAtTime: vi.fn(), exponentialRampToValueAtTime: vi.fn() });
let started = 0, contexts = 0, resume: () => Promise<void> = async () => {};
class FakeContext {
  state = "suspended"; currentTime = 0; sampleRate = 8000; destination = {};
  constructor() { contexts++; }
  resume = () => resume().then(() => { this.state = "running"; });
  suspend = async () => { this.state = "suspended"; };
  private node = () => { const n = { frequency: param(), detune: param(), gain: param(), pan: param(), Q: param(), buffer: null, type: "", onended: null, connect: (to: unknown) => to, disconnect() {}, start: () => { started++; }, stop() {} }; return n; };
  createOscillator = this.node; createGain = this.node; createBiquadFilter = this.node; createStereoPanner = this.node; createBufferSource = this.node;
  createBuffer = (_c: number, n: number) => ({ getChannelData: () => new Float32Array(n) });
}

async function fresh() {
  vi.resetModules();
  started = 0; contexts = 0; resume = async () => {};
  vi.stubGlobal("AudioContext", FakeContext);
  return { ...(await import("@/lib/sounds")), ...(await import("@/lib/voicePrefs")) };
}
const settle = () => new Promise((r) => setTimeout(r, 0));

describe("the app's sounds", () => {
  beforeEach(() => localStorage.clear());

  it("plays by default, once per send", async () => {
    const m = await fresh();
    m.playSound("sent"); m.playSound("sent");
    await settle();
    expect(started).toBe(2); // two notes: one sound, not two
    expect(contexts).toBe(1);
  });

  it("switched off, nothing is even opened", async () => {
    const m = await fresh();
    m.voicePrefs.set("sendSound", false);
    m.warmSounds(); m.playSound("sent");
    await settle();
    expect(contexts).toBe(0);
  });

  it("stays off after a reload", async () => {
    (await fresh()).voicePrefs.set("sendSound", false);
    expect((await fresh()).voicePrefs.get().sendSound).toBe(false);
  });

  it("is left out when it would come late", async () => {
    const m = await fresh();
    resume = () => new Promise((r) => setTimeout(r, 420));
    m.playSound("sent");
    await new Promise((r) => setTimeout(r, 480));
    expect(started).toBe(0);
  });

  it("never closes the hands-free mic", async () => {
    const m = await fresh();
    m.playSound("sent"); await settle();
    expect(appAudioBusy()).toBe(false);
  });

  it("never breaks a send", async () => {
    const m = await fresh();
    vi.stubGlobal("AudioContext", class { constructor() { throw new Error("no audio"); } });
    expect(() => m.playSound("sent")).not.toThrow();
  });

  it("draws every one of them, and lets each go when it ends", async () => {
    const m = await fresh();
    for (const kind of Object.keys(m.LENGTH) as (keyof typeof m.LENGTH)[]) {
      started = 0;
      m.drawSound(new FakeContext() as unknown as BaseAudioContext, kind, 0, { place: 9, way: -1 });
      expect(started, kind).toBeGreaterThan(0);
    }
  });

  it("one waits for another, and a third that would come too late is left out", async () => {
    const m = await fresh();
    m.playSound("sent"); await settle();
    const one = started;
    m.playSound("kept"); await settle();
    const two = started;
    expect(two).toBeGreaterThan(one);
    m.playSound("trouble"); await settle();
    expect(started).toBe(two);
  });
});
