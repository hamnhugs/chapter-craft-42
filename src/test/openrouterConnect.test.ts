import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { prepareConnect, redeemConnectCode } from "@/lib/openrouterAuth";

const ok = (body: unknown) => ({ ok: true, json: async () => body }) as Response;

describe("connecting OpenRouter in a small window", () => {
  beforeEach(() => sessionStorage.clear());
  afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); });

  it("asks for S256, a state, a suggested limit, and our own callback page", async () => {
    const { url, state } = await prepareConnect(10);
    const u = new URL(url);
    expect(u.origin + u.pathname).toBe("https://openrouter.ai/auth");
    expect(u.searchParams.get("callback_url")).toBe(`${location.origin}/openrouter-callback.html`);
    expect(u.searchParams.get("code_challenge_method")).toBe("S256");
    expect(u.searchParams.get("state")).toBe(state);
    expect(u.searchParams.get("limit")).toBe("10");
    const { verifier } = JSON.parse(sessionStorage.getItem("or_connect_attempt")!);
    expect(url).not.toContain(verifier);
  });

  it("trades a code, or a pasted callback address, for the key, once", async () => {
    const f = vi.fn(async (_u: string, _i: RequestInit) => ok({ key: "sk-or-x" }));
    vi.stubGlobal("fetch", f);
    await prepareConnect();
    expect(await redeemConnectCode(" https://x.test/openrouter-callback.html?code=abc%2B1&state=s ")).toBe("sk-or-x");
    expect(JSON.parse(String(f.mock.calls[0][1].body))).toMatchObject({ code: "abc+1", code_challenge_method: "S256" });
    await expect(redeemConnectCode("abc")).rejects.toThrow(/ran out of time/);
  });

  it("refuses an attempt older than OpenRouter's ten minutes", async () => {
    await prepareConnect();
    vi.useFakeTimers({ now: Date.now() + 11 * 60_000 });
    await expect(redeemConnectCode("abc")).rejects.toThrow(/ran out of time/);
  });
});
