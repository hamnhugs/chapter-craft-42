import { describe, expect, it } from "vitest";
import { realUsd, upstreamBody } from "../../supabase/functions/starter-chat/money";
import { isSimple, ADVANCED_SECTIONS } from "@/lib/simpleMode";
import { pickSponsor, safeLink, sponsorImageUrl, type Sponsor } from "@/lib/sponsors";

const price = { model: "x/y", price_in: 1, price_out: 2 };

describe("free mode on the house key", () => {
  it("sends the admin's models, best first, and asks OpenRouter for the bill", () => {
    const b = upstreamBody({ messages: [{ role: "user", content: "hi" }], stream: true }, "old/model", ["a/one", "b/two"]);
    expect(b.model).toBe("a/one");
    expect((b as { models?: string[] }).models).toEqual(["a/one", "b/two"]);
    expect((b as { usage?: unknown }).usage).toEqual({ include: true });
  });

  it("keeps the gateway request as it was", () => {
    const b = upstreamBody({ messages: [{ role: "user", content: "hi" }], stream: true, model: "sneaky/expensive" }, "old/model");
    expect(b.model).toBe("old/model");
    expect("models" in b).toBe(false);
    expect("usage" in b).toBe(false);
  });

  it("takes OpenRouter's own cost over our price", () => {
    expect(realUsd({ prompt_tokens: 1000, completion_tokens: 1000, cost: 0.0004 }, price)).toBe(0.0004);
    expect(realUsd({ prompt_tokens: 1_000_000, completion_tokens: 0 }, price)).toBe(1);
  });
});

describe("simple mode", () => {
  it("hides keys and models from someone with no key of their own", () => {
    expect(isSimple({})).toBe(true);
    expect(isSimple({ apiKey: "sk" })).toBe(false);
    expect(isSimple({ nvidiaKeyLast4: "1234" })).toBe(false);
    expect(isSimple({}, { admin: true })).toBe(false);
    expect(isSimple({}, { advanced: true })).toBe(false);
    expect(ADVANCED_SECTIONS.has("keys") && ADVANCED_SECTIONS.has("models")).toBe(true);
    expect(ADVANCED_SECTIONS.has("voice")).toBe(false);
  });
});

describe("sponsors", () => {
  const sp = (id: string, weight = 1): Sponsor => ({ id, business_name: id, headline: "", body: "", image_path: null, link_url: null, active: true, weight, starts_on: null, ends_on: null });

  it("rotates, giving a heavier share more turns", () => {
    const list = [sp("a", 1), sp("b", 3)];
    const seen = Array.from({ length: 8 }, (_, t) => pickSponsor(list, t)!.id);
    expect(seen.filter((x) => x === "b").length).toBe(6);
    expect(seen.filter((x) => x === "a").length).toBe(2);
    expect(pickSponsor([], 3)).toBeNull();
  });

  it("links only https, and pictures only from the sponsors bucket", () => {
    expect(safeLink("https://bakery.example")).toBe("https://bakery.example");
    expect(safeLink("javascript:alert(1)")).toBeNull();
    expect(safeLink("http://bakery.example")).toBeNull();
    expect(sponsorImageUrl("abc.png")).toMatch(/\/storage\/v1\/object\/public\/sponsors\/abc\.png$/);
    expect(sponsorImageUrl("../../secret")).toBeNull();
    expect(sponsorImageUrl("https://evil.example/x.png")).toBeNull();
  });
});
