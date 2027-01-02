// The two versions of the walkthrough, clicked through: Simple never mentions
// a key or a model; Advanced starts with them.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";

const h = vi.hoisted(() => ({ chooseModel: vi.fn(), wake: vi.fn(), starter: { open: true, left: 30, each: 30 } as { open: boolean; left: number; each: number } | null }));
vi.mock("@/context/AppContext", () => ({ useApp: () => ({ books: [], addBook: vi.fn(), addChapters: vi.fn(), loadFocus: vi.fn(), setActiveTab: vi.fn() }) }));
vi.mock("@/hooks/useAuth", () => ({ useAuth: () => ({ user: { id: "u1" } }) }));
vi.mock("@/components/WelcomeGate", () => ({ useConsentResolved: () => true }));
vi.mock("@/components/ThemedWorm", () => ({ default: () => null }));
vi.mock("@/components/model-picker/ConnectOpenRouter", () => ({ default: () => <button>Wake me up</button> }));
vi.mock("@/hooks/useReadScreen", () => ({ useReadScreen: () => ({ can: false, on: false, toggle: () => {} }) }));
vi.mock("@/lib/modelMarket", () => ({ fetchMarket: async () => ({ models: [] }), fetchGeminiMarket: async () => [] }));
vi.mock("@/hooks/useChatSettings", () => ({
  useChatSettings: () => ({ apiKey: "", nvidiaKeyLast4: "", geminiApiKey: "", vercelApiKey: "", selectedModel: "", loaded: true, chooseModel: h.chooseModel, saveApiKey: vi.fn(), saveNvidiaKey: vi.fn(), saveVercelKey: vi.fn() }),
}));
vi.mock("@/lib/starter", () => ({ checkStarter: async () => h.starter, useStarter: () => h.starter, starterUsable: () => true }));
vi.mock("@/lib/brain", async (real) => ({ ...(await real<typeof import("@/lib/brain")>()), wake: h.wake }));

import SetupWizard from "@/components/SetupWizard";
import { closeSetup, openSetup } from "@/lib/setupNav";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
Element.prototype.scrollTo = (() => {}) as typeof Element.prototype.scrollTo; // jsdom has none
let root: Root | null = null;
const settle = () => act(async () => { await new Promise((r) => setTimeout(r, 30)); });
const show = async () => {
  const box = document.body.appendChild(document.createElement("div"));
  root = createRoot(box);
  act(() => root!.render(<MemoryRouter><SetupWizard /></MemoryRouter>));
  await settle();
};
const button = (words: string) => [...document.querySelectorAll("button")].find((b) => (b.querySelector("b") ?? b).textContent?.includes(words)) as HTMLButtonElement | undefined;
const tap = async (words: string) => { act(() => button(words)!.click()); await settle(); };
const page = () => document.body.textContent ?? "";

beforeEach(() => {
  localStorage.clear();
  h.chooseModel.mockClear();
  h.wake.mockReset();
  h.wake.mockResolvedValue({ ok: true, brain: { id: "starter:Bookworm", name: "Bookworm" }, hello: "Hi there!" });
  h.starter = { open: true, left: 30, each: 30 };
});
afterEach(() => { act(() => { closeSetup(); root?.unmount(); }); document.body.innerHTML = ""; });

describe("the two walkthroughs", () => {
  it("opens by itself for a new person and asks which", async () => {
    await show();
    expect(button("Simple") && button("Advanced")).toBeTruthy();
    expect(button("Wake me up")).toBeUndefined();
  });

  it("Simple goes straight to the book, on the house", async () => {
    await show();
    await tap("Simple");
    expect(page()).toContain("What shall we read?");
    expect(h.chooseModel).toHaveBeenCalledWith("starter:Bookworm");
    expect(localStorage.getItem("bw_advanced_settings")).toBeNull();
    expect(document.querySelectorAll(".su-path li")).toHaveLength(2);
  });

  it("Simple says so when it could not wake, and can be tried again", async () => {
    h.wake.mockResolvedValue({ ok: false, why: "busy" });
    await show();
    await tap("Simple");
    expect(document.querySelector('[role="alert"]')?.textContent).toContain("could not wake up");
    expect(button("Simple")).toBeTruthy();
    expect(h.chooseModel).not.toHaveBeenCalled();
  });

  it("Advanced shows the sign-in and keys, turns every setting on, and can go back", async () => {
    await show();
    await tap("Advanced");
    expect(button("Wake me up")).toBeTruthy();
    expect(localStorage.getItem("bw_advanced_settings")).toBe("1");
    expect(document.querySelectorAll(".su-path li")).toHaveLength(3);
    await tap("Go back");
    expect(button("Simple")).toBeTruthy();
  });

  it("Simple is closed, not broken, when today's free questions are gone", async () => {
    h.starter = { open: false, left: 0, each: 30 };
    await show();
    expect(button("Simple")!.disabled).toBe(true);
    expect(button("Advanced")!.disabled).toBe(false);
  });

  it("someone who came to sign in is not asked", async () => {
    localStorage.setItem("setup_wizard_done", "1");
    await show();
    act(() => openSetup("connect"));
    await settle();
    expect(button("Wake me up")).toBeTruthy();
    expect(button("Simple")).toBeUndefined();
  });
});
