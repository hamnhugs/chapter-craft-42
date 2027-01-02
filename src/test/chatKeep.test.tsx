import { act } from "react";
import { createRoot } from "react-dom/client";
import { beforeEach, describe, expect, it, vi } from "vitest";
import MessageGuard from "@/components/MessageGuard";
import { chatCopy, CUT_OFF, cutOff, replyDraft, toKeep } from "@/lib/chatKeep";

const m = (id: string, content = id, o = {}) => ({ id, role: "user", content, ...o });
beforeEach(() => { localStorage.clear(); sessionStorage.clear(); });

describe("the copy on this device", () => {
  it("keeps the newest real messages, in order, per person", () => {
    chatCopy.save("u1", [m("a"), m("card", "x", { displayOnly: true }), m("err", "❌ no"), m("b")]);
    expect(chatCopy.read("u1").map((x) => x.id)).toEqual(["a", "b"]);
    expect(chatCopy.read("u2")).toEqual([]);
    expect(toKeep(Array.from({ length: 90 }, (_, i) => m(`${i}`))).map((x) => x.id)).toHaveLength(60);
    expect(toKeep([m("old", "x".repeat(299_999)), m("new", "hello")]).map((x) => x.id)).toEqual(["new"]);
  });
  it("goes with a clear, and with signing out", () => {
    chatCopy.save("u1", [m("a")]);
    replyDraft.note("u1", { id: "r", text: "hi", bookId: null, after: "a" });
    chatCopy.save("u2", [m("z")]);
    chatCopy.forget("u1");
    expect([chatCopy.read("u1"), replyDraft.left("u1"), chatCopy.read("u2").length]).toEqual([[], [], 1]);
    chatCopy.forgetAll();
    expect(localStorage.length).toBe(0);
  });
  it("nonsense in storage is no chat, not a crash", () => {
    localStorage.setItem("cc-chat-copy:u1", '[{"id":1},null,"x"]');
    localStorage.setItem("cc-chat-draft:u1:r", "{oops");
    expect(chatCopy.read("u1")).toEqual([]);
    expect(replyDraft.left("u1")).toEqual([]);
  });
});

describe("a half-written reply", () => {
  it("is found again after a refresh, until it is saved", () => {
    replyDraft.note("u1", { id: "r", text: "The whale", bookId: "b", after: "q" });
    expect(replyDraft.left("u1")[0]).toMatchObject({ id: "r", text: "The whale", after: "q" });
    replyDraft.done("u1", "r");
    expect(replyDraft.left("u1")).toEqual([]);
  });
  it("another tab still writing keeps its own; an abandoned or ancient one doesn't", () => {
    replyDraft.note("u1", { id: "r", text: "x", bookId: null, after: "q" });
    sessionStorage.clear(); // now a different tab
    expect(replyDraft.left("u1")).toEqual([]);
    expect(replyDraft.left("u1", Date.now() + 60_000)).toHaveLength(1);
    expect(replyDraft.left("u1", Date.now() + 25 * 3_600_000)).toEqual([]);
  });
  it("says where it broke off, once", () => {
    expect(cutOff(cutOff("The whale "))).toBe(`The whale\n\n${CUT_OFF}`);
  });
});

it("one message that can't be drawn leaves the rest, and shows its words", () => {
  const quiet = vi.spyOn(console, "error").mockImplementation(() => {});
  const Bad = ({ ok }: { ok: boolean }) => { if (!ok) throw new Error("odd table"); return <p>fine</p>; };
  const el = document.createElement("div");
  const root = createRoot(el);
  const draw = (text: string, ok: boolean) => act(() => root.render(<><p>before</p><MessageGuard text={text}><Bad ok={ok} /></MessageGuard><p>after</p></>));
  draw("its words", false);
  expect(el.textContent).toContain("before");
  expect(el.textContent).toContain("its words");
  expect(el.textContent).toContain("after");
  draw("more words", true);
  expect(el.textContent).toBe("beforefineafter");
  quiet.mockRestore();
});
