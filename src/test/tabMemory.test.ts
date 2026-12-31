import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { recallTab, rememberTab } from "@/lib/tabMemory";

describe("tab memory across a reload", () => {
  beforeEach(() => { sessionStorage.clear(); localStorage.clear(); });

  it("starts on the default (Chat) when nothing was remembered", () => {
    expect(recallTab()).toBeNull();
  });

  it("brings back the tab this browser tab was on", () => {
    rememberTab("library");
    expect(recallTab()).toBe("library");
    rememberTab("settings");
    expect(recallTab()).toBe("settings");
  });

  it("an open notebook comes back as the notebook list", () => {
    rememberTab("wiki");
    expect(recallTab()).toBe("wikis");
  });

  it("ignores anything that is not a tab", () => {
    sessionStorage.setItem("cc.activeTab", "nonsense");
    expect(recallTab()).toBeNull();
  });

  it("after the page was killed (no session), a recent tab still comes back", () => {
    rememberTab("library");
    sessionStorage.clear();
    expect(recallTab()).toBe("library");
  });

  it("but a stale one does not: tomorrow starts on Chat", () => {
    const t0 = Date.now();
    rememberTab("library");
    sessionStorage.clear();
    expect(recallTab(t0 + 31 * 60_000)).toBeNull();
  });
});

describe("reloads onto a new build wait for an upload", () => {
  const reload = vi.fn();
  beforeEach(() => {
    vi.resetModules();
    sessionStorage.clear();
    reload.mockReset();
    Object.defineProperty(window, "location", { configurable: true, value: { ...window.location, reload, pathname: "/" } });
    // The page runs build "old"; the server's index.html now loads "new".
    document.head.innerHTML = '<script type="module" src="/assets/index-old.js"></script>';
    vi.stubGlobal("fetch", vi.fn(async () => new Response('<script type="module" src="/assets/index-new.js"></script>')));
  });
  afterEach(() => vi.unstubAllGlobals());

  it("reloads at once when nothing is held", async () => {
    const { reloadIfNewBuild } = await import("@/lib/lazyFresh");
    expect(await reloadIfNewBuild()).toBe(true);
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it("waits while an upload runs, then reloads when it ends", async () => {
    const { holdReloads, reloadIfNewBuild } = await import("@/lib/lazyFresh");
    const release = holdReloads();
    expect(await reloadIfNewBuild()).toBe(true);
    expect(reload).not.toHaveBeenCalled();
    release();
    release(); // idempotent
    expect(reload).toHaveBeenCalledTimes(1);
  });

  describe("coming back to the app", () => {
    const comeBack = async (awayMs: number, meanwhile?: () => void) => {
      const { refreshOnReturn } = await import("@/lib/lazyFresh");
      let state = "visible", now = Date.now();
      const vis = vi.spyOn(document, "visibilityState", "get").mockImplementation(() => state as DocumentVisibilityState);
      const clock = vi.spyOn(Date, "now").mockImplementation(() => now);
      const off = refreshOnReturn();
      state = "hidden"; document.dispatchEvent(new Event("visibilitychange"));
      now += awayMs; state = "visible"; document.dispatchEvent(new Event("visibilitychange"));
      meanwhile?.();
      await new Promise((r) => setTimeout(r, 20));
      off(); vis.mockRestore(); clock.mockRestore();
    };
    const writing = (text: string) => { const t = document.createElement("textarea"); t.value = text; document.body.appendChild(t); return () => t.remove(); };
    it("a short trip moves onto the new version", async () => { await comeBack(2 * 60_000); expect(reload).toHaveBeenCalledTimes(1); });
    it("a glance at another app does not", async () => { await comeBack(20_000); expect(reload).not.toHaveBeenCalled(); });
    it("never while something is being written, unless they were gone long", async () => {
      const done = writing("Half a note");
      await comeBack(2 * 60_000); expect(reload).not.toHaveBeenCalled();
      await comeBack(11 * 60_000); expect(reload).toHaveBeenCalledTimes(1);
      done();
    });
    it("an empty box does not count", async () => { const done = writing(" "); await comeBack(2 * 60_000); done(); expect(reload).toHaveBeenCalledTimes(1); });
    it("not if they started something while it was checking, nor right after it", async () => {
      const { holdReloads } = await import("@/lib/lazyFresh");
      let release = () => {};
      await comeBack(2 * 60_000, () => { release = holdReloads(); });
      release(); expect(reload).not.toHaveBeenCalled();
    });
  });

  it("does nothing when the build is current", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response('<script type="module" src="/assets/index-old.js"></script>')));
    const { reloadIfNewBuild } = await import("@/lib/lazyFresh");
    expect(await reloadIfNewBuild()).toBe(false);
    expect(reload).not.toHaveBeenCalled();
  });
});
