import { beforeEach, describe, expect, it, vi } from "vitest";
import { cutShortUsd, heldUsd, usageReader } from "../../supabase/functions/starter-chat/money";
import { creditsAnswer, dollars, priceOf, readCredits } from "@/lib/credits";
import { chooseVoice, dressVoice, rankVoices, voiceScore } from "@/lib/freeVoice";

const v = (name: string, lang = "en-US", o = {}) => ({ name, lang, voiceURI: name, localService: true, default: false, ...o }) as SpeechSynthesisVoice;

describe("credits", () => {
  const c = readCredits({ enabled: true, price_cents: 500, pack_usd: 4, usd: "3.999", using: true })!;
  it("reads what the server says, and nothing else", () => {
    expect(c).toEqual({ enabled: true, priceCents: 500, packUsd: 4, usd: 3.999, using: true });
    expect(readCredits({})).toBeNull();
    expect(readCredits(null)).toBeNull();
  });
  it("never shows more than there is", () => {
    expect(dollars(c.usd)).toBe("$3.99");
    expect(priceOf(c)).toBe("$5");
    expect(priceOf({ ...c, priceCents: 499 })).toBe("$4.99");
  });
  it("answers only when on, chosen and not empty", () => {
    expect(creditsAnswer(c)).toBe(true);
    for (const o of [{ enabled: false }, { using: false }, { usd: 0 }]) expect(creditsAnswer({ ...c, ...o })).toBe(false);
    expect(creditsAnswer(null)).toBe(false);
  });
  it("stopped half way costs what had been written, never the most", () => {
    const send = { messages: [{ role: "user", content: "x".repeat(7000) }], max_tokens: 4000 };
    const price = { model: "m", price_in: 3, price_out: 15 };
    const r = usageReader();
    for (let i = 0; i < 100; i++) r.push(new TextEncoder().encode('data: {"choices":[{"delta":{"content":"a"}}]}\n\n'));
    r.push(new TextEncoder().encode(": still here\n\ndata: [DONE]\n\n"));
    expect(r.pieces()).toBe(100);
    const cost = cutShortUsd(send, r.pieces(), price);
    expect(cost).toBeGreaterThan(0.006);
    expect(cost).toBeLessThan(heldUsd(send, price)! / 4);
  });
});

describe("the free voice", () => {
  beforeEach(() => localStorage.clear());
  it("the best-sounding one in their language, and no jokes", () => {
    const list = [v("Albert"), v("Samantha", "en-US", { default: true }), v("Ava (Premium)"), v("Microsoft Aria Online (Natural)", "en-US", { localService: false }), v("Thomas", "fr-FR"), v("Google UK English Female", "en-GB")];
    expect(rankVoices(list, "en-US").map((x) => x.name)).toEqual(["Microsoft Aria Online (Natural)", "Ava (Premium)", "Google UK English Female", "Samantha", "Albert"]);
    expect(rankVoices(list, "fr-CA").map((x) => x.name)).toEqual(["Thomas"]);
    expect(voiceScore(v("Samantha (Enhanced)"))).toBeGreaterThan(voiceScore(v("Samantha")));
  });
  it("the chosen one wins, and a device with one voice keeps it", () => {
    const has = (voices: SpeechSynthesisVoice[]) => vi.stubGlobal("speechSynthesis", { getVoices: () => voices });
    const u = () => ({ voice: null, lang: "" }) as unknown as SpeechSynthesisUtterance;
    has([v("Plain"), v("Nice (Premium)")]);
    expect(dressVoice(u()).voice?.name).toBe("Nice (Premium)");
    chooseVoice("Plain");
    expect(dressVoice(u()).voice?.name).toBe("Plain");
    chooseVoice("");
    has([v("Phone voice")]);
    expect(dressVoice(u()).voice).toBeNull();
    vi.unstubAllGlobals();
  });
});
