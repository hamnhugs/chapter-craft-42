import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { answer, LINES } from "@/front/pages";
import { chunksOf, wordsOf } from "@/front/front";
import { socialApp } from "@/lib/socialApp";

const html = readFileSync("src/front/front.html", "utf8");
const dom = new DOMParser().parseFromString(html, "text/html");
const lineFor = (q: string) => { const r = answer(q); return r.do === "line" ? r.line : r.do; };

describe("asking the front page", () => {
  it.each([
    ["Is it really free?", "w-free"], ["how much does it cost", "w-free"], ["do I need a credit card", "w-free"], ["what's the catch", "w-free"],
    ["What happens after the free questions?", "w-after"], ["how many questions do I get", "w-after"],
    ["Does it work on iPhone?", "w-iphone"], ["is there an app for ios", "w-iphone"], ["Is there an Android app?", "w-android"], ["does it work with the screen off", "w-android"],
    ["What can't it do?", "w-over"], ["What can’t it do?", "w-over"], ["what cant it do", "w-over"],
    ["What if it is wrong?", "w-wrong"], ["does it make things up", "w-wrong"], ["can I trust it", "w-wrong"],
    ["how do I know where the answer came from, does it show the page", "w-page"], ["What about paper books?", "w-paper"], ["can I scan a textbook", "w-paper"],
    ["Can I save notes?", "w-notes"], ["Can I use an EPUB?", "w-files"], ["can I upload my own book", "w-files"], ["does it work with kindle", "w-files"],
    ["How do I delete my account?", "w-delete"], ["Is it private?", "w-kept"], ["who sees my books", "w-kept"], ["do you sell my data", "w-sell"],
    ["which ai model is it", "w-ai"], ["Is it hands free?", "w-hands"], ["can I talk to it", "w-hands"], ["What voice does it use?", "w-read"], ["what is this", "w-read"],
    ["does it keep my place", "w-place"],
    ["read to me", "read"], ["Read to me.", "read"], ["stop", "stop"], ["sign me up", "start"], ["page five", "page"], ["go to page 3", "page"], ["hello", "hello"],
  ])("%s → %s", (q, want) => expect(lineFor(q)).toBe(want));

  it("doesn't guess, and never encourages using it at the wheel", () => {
    expect(lineFor("who won the world cup in 1998")).toBe("none");
    expect(lineFor("???")).toBe("none");
    const car = answer("can I use it hands free while driving");
    expect(car.do === "none" && car.say).toContain("road");
  });
  it("every answer points at words that are printed, and every link asks something it knows", () => {
    for (const l of LINES) expect(dom.getElementById(l.line)?.closest(".fd-leaf")?.id, l.line).toMatch(/^p\d$/);
    for (const a of dom.querySelectorAll<HTMLAnchorElement>("[data-q]")) {
      const r = answer(a.dataset.q!), to = a.getAttribute("href")!.slice(1);
      if (r.do === "read") continue;
      expect(r.do === "line" && dom.getElementById(r.line)?.closest(".fd-leaf")?.id, a.dataset.q).toBe(to);
    }
  });
  it("claims nothing the app can't do", () => {
    expect(dom.body.textContent).not.toMatch(/\bWord (file|doc)|any book|while you drive|unlimited|only you can|testimonial/i);
  });
});

describe("reading along", () => {
  it("splits into words once and keeps the text and the links", () => {
    const el = document.createElement("p");
    el.innerHTML = 'The app is a <a href="x">download from us</a>, not a trap.';
    const words = wordsOf(el).map((w) => w.textContent);
    expect(words).toEqual(["The", "app", "is", "a", "download", "from", "us", ",", "not", "a", "trap."]);
    expect(wordsOf(el)).toHaveLength(11);
    expect(el.textContent).toBe("The app is a download from us, not a trap.");
    expect(el.querySelector("a")?.textContent).toBe("download from us");
  });
  it("goes a sentence at a time and loses nothing", () => {
    expect(chunksOf(["One ", "two. ", "Three? ", "four "])).toEqual([{ from: 0, to: 2 }, { from: 2, to: 3 }, { from: 3, to: 4 }]);
  });
});

it("knows the browsers inside social apps, where Google won't sign anyone in", () => {
  expect(socialApp("Mozilla/5.0 (iPhone) AppleWebKit Mobile/15E148 Instagram 350.0")).toBe("Instagram");
  expect(socialApp("Mozilla/5.0 (Linux; Android 16) Chrome/158 Mobile musical_ly_2024 BytedanceWebview/d8a21c6")).toBe("TikTok");
  expect(socialApp("Mozilla/5.0 (Linux; Android 16; SM-A165) Chrome/159.0.0.0 Mobile Safari/537.36")).toBeNull();
});
