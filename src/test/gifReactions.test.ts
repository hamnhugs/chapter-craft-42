import { describe, expect, it } from "vitest";
import { gifAllowed, isGiphyMedia, takeGifCue, withoutCue } from "@/lib/gifReactions";

describe("GIF reactions", () => {
  it("takes the cue off the end of a reply", () => {
    expect(takeGifCue("You finished the whole book! {gif: happy dance}")).toEqual({ text: "You finished the whole book!", query: "happy dance" });
    expect(takeGifCue("No cue here.")).toEqual({ text: "No cue here.", query: null });
  });

  it("ignores a cue that isn't at the end, or carries a link", () => {
    expect(takeGifCue("{gif: cat} and then more words.").query).toBeNull();
    expect(takeGifCue("Nice {gif: https://evil.example/x}").query).toBeNull();
  });

  it("never shows a half-written cue while the reply streams", () => {
    expect(withoutCue("Great job! {gi")).toBe("Great job!");
    expect(withoutCue("Great job! {gif: hap")).toBe("Great job!");
    expect(withoutCue("Great job! {gif: happy}")).toBe("Great job!");
    expect(withoutCue("A set {1, 2} stays")).toBe("A set {1, 2} stays");
  });

  it("allows at most one GIF in any five replies", () => {
    const gif = { name: "gif", summary: "x", ok: true, gif: { id: "1", url: "https://media.giphy.com/media/1/200.webp", width: 1, height: 1, title: "x" } };
    const plain = { role: "assistant" };
    const withGif = { role: "assistant", toolEvents: [gif] };
    expect(gifAllowed([])).toBe(true);
    expect(gifAllowed([withGif, plain, plain, plain])).toBe(false);
    expect(gifAllowed([withGif, plain, plain, plain, plain])).toBe(true);
    expect(gifAllowed([withGif, { role: "user" }, plain, { role: "user" }, plain, plain])).toBe(false);
  });

  it("draws only Giphy's own media host", () => {
    expect(isGiphyMedia("https://media.giphy.com/media/abc/200.webp")).toBe(true);
    expect(isGiphyMedia("https://media.giphy.com.evil.example/media/abc")).toBe(false);
    expect(isGiphyMedia("http://media.giphy.com/media/abc/200.gif")).toBe(false);
    expect(isGiphyMedia("https://evil.example/media/abc.gif")).toBe(false);
  });
});
