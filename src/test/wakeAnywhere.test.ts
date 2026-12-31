import { describe, it, expect, beforeEach, vi } from "vitest";

// A fake Android app on the other end of the message port.
let sent: Record<string, unknown>[];
let port: { postMessage: (d: string) => void; onmessage: ((e: { data: unknown }) => void) | null };
const fromApp = (msg: object) => port.onmessage!({ data: JSON.stringify(msg) });
const lastWake = () => sent.filter((m) => m.type === "wake-enable").at(-1);

async function load() {
  vi.resetModules();
  sent = [];
  port = { postMessage: (d) => { sent.push(JSON.parse(d)); }, onmessage: null };
  (window as unknown as { BookwormNative: unknown }).BookwormNative = port;
  return import("@/lib/nativeShell");
}

describe("the wake phrase with the app closed", () => {
  beforeEach(() => {
    const kept = new Map<string, string>();
    vi.stubGlobal("localStorage", { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => { kept.set(k, v); }, removeItem: (k: string) => { kept.delete(k); } });
  });

  it("is off until asked for, then listens everywhere", async () => {
    const shell = await load();
    fromApp({ type: "info", wakeBackground: true });
    expect(lastWake()).toMatchObject({ enabled: false, ask: false });
    shell.setWakePhraseEnabled(true);
    expect(lastWake()).toMatchObject({ enabled: true, background: true, ask: true });
  });

  it("can be kept to the open app, and a page load repeats the choice without asking again", async () => {
    let shell = await load();
    shell.setWakePhraseEnabled(true);
    shell.setWakeBackgroundEnabled(false);
    shell = await load();
    fromApp({ type: "info", wakeBackground: true });
    expect(lastWake()).toMatchObject({ enabled: true, background: false, ask: false });
  });

  it("stays off after Stop on the notification while no page was there", async () => {
    (await load()).setWakePhraseEnabled(true);
    const shell = await load();
    fromApp({ type: "info", wakeBackground: true, wakeOn: false, wakeBackgroundOn: true });
    expect(lastWake()).toMatchObject({ enabled: false });
    expect(shell.wakePhraseEnabled()).toBe(false);
  });

  it("stays on when the app was killed before the page's copy was saved", async () => {
    const shell = await load(); // nothing in localStorage
    fromApp({ type: "info", wakeBackground: true, wakeOn: true, wakeBackgroundOn: false });
    expect(lastWake()).toMatchObject({ enabled: true, background: false, ask: false });
    expect(shell.wakePhraseEnabled()).toBe(true);
  });

  it("knows an older app can't do it", async () => {
    const shell = await load();
    fromApp({ type: "info", wake: true });
    expect(shell.nativeInfo().background).toBe(false);
  });
});
