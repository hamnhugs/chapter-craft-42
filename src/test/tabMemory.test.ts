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

  it("does nothing when the build is current", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response('<script type="module" src="/assets/index-old.js"></script>')));
    const { reloadIfNewBuild } = await import("@/lib/lazyFresh");
    expect(await reloadIfNewBuild()).toBe(false);
    expect(reload).not.toHaveBeenCalled();
  });
});
