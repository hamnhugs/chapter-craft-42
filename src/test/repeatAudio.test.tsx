import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { it, expect, vi, afterEach } from "vitest";

// Hearing a reply twice must not buy it twice.
const v = vi.hoisted(() => ({ synth: null as any, set: { inworldEnabled: true, inworldVoiceId: "Ashley", inworldModel: "m", inworldDelivery: "d", inworldDirection: "" } as any }));
vi.mock("@/hooks/useChatSettings", () => ({ useChatSettings: () => v.set }));
vi.mock("@/lib/inworldTts", () => ({ contextBefore: () => "", synthesizeSpeech: (...a: any[]) => v.synth(...a) }));
vi.mock("@/lib/sprite/voiceTap", () => ({ attachVoiceTap: () => {}, noteWordBoundary: () => {}, resumeVoiceTap: () => {}, duckVoice: () => false }));
import { useReadAloud, type ReadAloudController } from "@/hooks/useReadAloud";

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
class FakeAudio extends EventTarget {
  src = ""; paused = true; ended = false; duration = 1; currentTime = 0; readyState = 4; playbackRate = 1; onended: any; onerror: any; onloadedmetadata: any;
  play() { this.paused = false; setTimeout(() => this.onended?.(), 0); return Promise.resolve(); }
  pause() { this.paused = true; }
}
afterEach(() => vi.unstubAllGlobals());

it("replays the audio it has, and buys it again only for another voice", async () => {
  vi.stubGlobal("Audio", FakeAudio);
  URL.createObjectURL = () => "blob:x"; URL.revokeObjectURL = () => {};
  v.synth = vi.fn(async () => new ArrayBuffer(8));
  let ctl!: ReadAloudController;
  const Probe = () => { ctl = useReadAloud(); return null; };
  const root = createRoot(document.createElement("div"));
  await act(async () => root.render(<Probe />));
  const hear = (t: string) => act(async () => { await new Promise<void>((r) => ctl.speak(t, { onDone: () => r() })); });
  const reply = "The frogs are described on p. 1 of the book. They sing all night long in the rain.";
  await hear(reply);
  expect(v.synth.mock.calls.map((c: any[]) => c[0])).toEqual(["The frogs are described on page 1 of the book.", "They sing all night long in the rain."]);
  await hear(reply);
  expect(v.synth).toHaveBeenCalledTimes(2);
  v.set = { ...v.set, inworldVoiceId: "Dennis" };
  await act(async () => root.render(<Probe />));
  await hear(reply);
  expect(v.synth).toHaveBeenCalledTimes(4);
  await act(async () => root.unmount());
});
