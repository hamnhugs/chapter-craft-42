import { describe, it, expect } from "vitest";
import { isRepeatRequest, lastReply, parseVoiceNav } from "@/lib/voiceNav";

const tab = (t: string) => { const n = parseVoiceNav(t); return n?.kind === "tab" ? n.tab : null; };

describe("moving around by voice", () => {
  it.each([
    ["Switch back to the chat tab.", "chat"], ["go to chat", "chat"], ["okay take me back to the chat please", "chat"],
    ["chat tab", "chat"], ["can you go back to the conversation", "chat"], ["back to chat", "chat"], ["switch tabs to the chat", "chat"],
    ["open my library", "library"], ["show me my books", "library"], ["go to the library tab", "library"],
    ["open the reader", "viewer"], ["go to the read tab", "viewer"], ["go back to my book", "viewer"],
    ["open notebooks", "wikis"], ["go to the notebook tab", "wikis"], ["show me my notebooks", "wikis"], ["open settings", "settings"],
  ])("%s → %s", (said, want) => expect(tab(said)).toBe(want));

  it.each([
    "open my notebook about frogs", "open my frog notebook", "open the notebook", "what does the chat tab do",
    "tell me about the library of alexandria", "how do I go back to the chat tab if I get lost", "read", "chat",
    "make a notebook called settings", "show me the book by darwin", "let's chat about frogs", "go to chapter two", "go on",
  ])("left to the model: %s", (said) => expect(parseVoiceNav(said)).toBeNull());

  it("back and scrolling", () => {
    expect(parseVoiceNav("go back")).toEqual({ kind: "back" });
    expect(parseVoiceNav("go back to where I was")).toEqual({ kind: "back" });
    expect(parseVoiceNav("scroll down a little bit")).toEqual({ kind: "scroll", to: "down" });
    expect(parseVoiceNav("scroll back to the top")).toEqual({ kind: "scroll", to: "top" });
  });

  it("pages turn only in the reader", () => {
    expect(parseVoiceNav("next page")).toBeNull();
    const r = { reading: true };
    expect(parseVoiceNav("next page", r)).toEqual({ kind: "page", delta: 1 });
    expect(parseVoiceNav("turn the page", r)).toEqual({ kind: "page", delta: 1 });
    expect(parseVoiceNav("go back a page", r)).toEqual({ kind: "page", delta: -1 });
    expect(parseVoiceNav("previous page please", r)).toEqual({ kind: "page", delta: -1 });
    expect(parseVoiceNav("go to page 42", r)).toEqual({ kind: "page-number", page: 42 });
    expect(parseVoiceNav("what is on the next page", r)).toBeNull();
  });
});

describe("say it again", () => {
  it.each([
    "Repeat that.", "repeat", "can you repeat the last message please", "please repeat your last message", "say that again", "could you say that one more time",
    "repeat what you just said", "what did you say?", "sorry, what was that", "read the last message again", "play the last reply", "replay the last message",
    "Can I hear that again?", "repeat that for me", "I didn't catch that", "repeat the last thing you said", "say it again please", "can you repeat that back to me",
  ])("%s", (t) => { expect(isRepeatRequest(t)).toBe(true); expect(parseVoiceNav(t)).toEqual({ kind: "repeat" }); });

  it.each([
    "repeat that in spanish", "repeat that slower", "say that again but shorter", "what did you say about frogs", "repeat after me", "read the last chapter again",
    "what was the last message about", "say hello again", "play the last chapter", "tell me that story again", "again", "last message",
  ])("left to the model: %s", (t) => expect(isRepeatRequest(t)).toBe(false));

  it("finds the last thing said, not a card beside it", () => {
    const r = (content: string, x = {}) => ({ role: "assistant", content, ...x });
    expect(lastReply([r("old"), r("Frogs sing."), { role: "user", content: "ok" }, r("card", { id: "websearch-card-1" })])).toEqual({ text: "Frogs sing.", index: 1 });
    expect(lastReply([r("", { toolEvents: [{ summary: "Saved the note." }] })])?.text).toBe("Saved the note.");
    expect(lastReply([{ role: "user", content: "hi" }])).toBeNull();
  });
});
