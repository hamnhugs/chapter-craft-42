import { readFileSync } from "node:fs";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { heldUsd, isQuestion, MAX_OUTPUT, realUsd, upstreamBody, usageReader } from "../../supabase/functions/starter-chat/money";

const rpc = vi.hoisted(() => vi.fn());
vi.mock("@/integrations/supabase/client", () => ({
  supabase: { rpc, auth: { getSession: async () => ({ data: { session: { access_token: "t" } } }), onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }) } },
}));
import { fetchAdminUsers } from "@/lib/adminApi";
import { allProviders, canAnswer, providerConfigured, resolveModel, STARTER_MODEL_ID } from "@/lib/providers/registry";
import { nextSetupStep, canOpenStep, openingStep } from "@/lib/setupNav";
import { checkStarter, readStatus, STARTER_CONTEXT, starterUsable } from "@/lib/starter";

const price = { model: "m", price_in: "0.5", price_out: "3" };
const user = (text: string) => ({ role: "user", content: text });

describe("what a free question may cost", () => {
  it("takes the model and the limits from us, never from the caller", () => {
    const sent = upstreamBody({ model: "dear/one", messages: [user("hi")], max_tokens: 90_000, stream: true, provider: { x: 1 }, n: 50 }, "house/model") as Record<string, unknown>;
    expect(sent.model).toBe("house/model");
    expect(sent.max_tokens).toBe(MAX_OUTPUT);
    expect(sent).not.toHaveProperty("n");
    expect(sent).not.toHaveProperty("provider");
    expect(upstreamBody({ messages: [], max_tokens: -5 }, "m").max_tokens).toBe(MAX_OUTPUT);
  });
  it("sets aside more than it can come to", () => {
    const text = "word ".repeat(4000); // about 4,000 tokens
    const held = heldUsd({ messages: [user(text)], max_tokens: MAX_OUTPUT }, price)!;
    expect(held).toBeGreaterThan(realUsd({ prompt_tokens: 4010, completion_tokens: MAX_OUTPUT }, price));
    expect(held).toBeLessThan(0.05);
  });
  it("counts a picture as a picture, and refuses what is too long", () => {
    const picture = { role: "user", content: [{ type: "image_url", image_url: { url: `data:image/png;base64,${"A".repeat(900_000)}` } }] };
    expect(heldUsd({ messages: [picture], max_tokens: 100 }, price)).toBeLessThan(0.01);
    expect(heldUsd({ messages: [user("x".repeat(300_000))], max_tokens: 100 }, price)).toBeNull();
  });
  it("bills thinking that only shows up in the total", () => {
    expect(realUsd({ prompt_tokens: 1000, completion_tokens: 100, total_tokens: 2100 }, price)).toBeCloseTo((1000 * 0.5 + 1100 * 3) / 1e6, 9);
  });
  it("a question is a person's message, not a tool round or a quiet job", () => {
    expect(isQuestion({ stream: true, messages: [user("hi")] })).toBe(true);
    expect(isQuestion({ stream: true, messages: [user("hi"), { role: "tool", content: "x" }] })).toBe(false);
    expect(isQuestion({ stream: false, messages: [user("hi")] })).toBe(false);
  });
  it("reads the bill from a stream cut anywhere", () => {
    const wire = `data: {"choices":[{"delta":{"content":"the \\"usage\\" word"}}]}\n\ndata: {"choices":[],"usage":{"prompt_tokens":7,"completion_tokens":3}}\n\ndata: [DONE]\n\n`;
    const bytes = new TextEncoder().encode(wire);
    for (const size of [1, 7, 64, 5000]) {
      const r = usageReader();
      for (let i = 0; i < bytes.length; i += size) r.push(bytes.slice(i, i + size));
      expect(r.usage()).toEqual({ prompt_tokens: 7, completion_tokens: 3 });
    }
  });
  it("only the function may spend: every purse call is closed to people", () => {
    const sql = readFileSync("supabase/migrations/20261231120000_front_door.sql", "utf8");
    for (const f of ["starter_begin(uuid, boolean, numeric)", "starter_settle(uuid, numeric, boolean)", "starter_model()", "starter_left(uuid)"]) {
      expect(sql).toContain(`revoke all on function public.${f} from public, anon, authenticated;`);
    }
  });
});

describe("free questions in the app", () => {
  beforeEach(() => rpc.mockReset());
  it("are a provider of their own that nobody can add by hand", () => {
    expect(resolveModel(STARTER_MODEL_ID).provider).toBe("starter");
    expect(allProviders()).not.toContain("starter");
    expect(canAnswer({ selectedModel: STARTER_MODEL_ID })).toBe(true);
    expect(canAnswer({ selectedModel: "google/x" })).toBe(false);
    expect(STARTER_CONTEXT).toBeLessThanOrEqual(60_000);
  });
  it("stop answering when the server says they are gone", async () => {
    rpc.mockResolvedValue({ data: [{ is_open: true, questions_left: 3, questions_each: 20 }], error: null });
    expect(await checkStarter("u")).toEqual({ open: true, left: 3, each: 20 });
    expect(providerConfigured("starter", {})).toBe(true);
    rpc.mockResolvedValue({ data: [{ is_open: true, questions_left: 0, questions_each: 20 }], error: null });
    await checkStarter("u");
    expect(starterUsable()).toBe(false);
  });
  it("are simply not offered before the database has them", async () => {
    rpc.mockResolvedValue({ data: null, error: { message: "no function" } });
    expect(await checkStarter("someone-else")).toBeNull();
    expect(readStatus([])).toBeNull();
  });
  it("skip the sign-in and the brain", () => {
    const f = { connected: false, hasModel: true, hasBook: false, free: true };
    expect(nextSetupStep(f)).toBe("book");
    expect(canOpenStep("book", f)).toBe(true);
    expect(canOpenStep("brain", f)).toBe(false);
    expect(openingStep(null, { ...f, hasBook: true })).toBe("connect");
  });
});

describe("the admin list", () => {
  it("never holds a key, even from a database that still sends them", async () => {
    rpc.mockResolvedValue({ data: [{ id: "1", email: "a@b.c", openrouter_api_key: "sk-SECRET", inworld_api_key: "", burplexity_api_token: null }, { id: "2", has_openrouter_key: true }], error: null });
    const users = await fetchAdminUsers();
    expect(JSON.stringify(users)).not.toContain("SECRET");
    expect(users.map((u) => [u.has_openrouter_key, u.has_inworld_key])).toEqual([[true, false], [true, false]]);
  });
});
