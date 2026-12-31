import { describe, expect, it, vi } from "vitest";
const rpc = vi.fn();
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc: (...a: unknown[]) => rpc(...a) } }));
import { reportText, sendReplyReport } from "@/lib/replyReport";

const r = { email: "a@b.co", reply: "x".repeat(9000), why: " rude ", model: "some/model" };

describe("reporting a reply", () => {
  it("fits what the database takes, and says why", () => {
    expect(reportText(r)).toHaveLength(4000);
    expect(reportText(r)).toContain("What is wrong: rude\n");
    expect(reportText({ ...r, why: "" })).toContain("not said");
  });
  it("says plainly when it did not send", async () => {
    rpc.mockResolvedValueOnce({ error: null });
    expect(await sendReplyReport(r)).toBeNull();
    rpc.mockResolvedValueOnce({ error: { code: "PGRST202", message: "no function" } });
    expect(await sendReplyReport(r)).toMatch(/did not send/);
    rpc.mockResolvedValueOnce({ error: { code: "54000", message: "many" } });
    expect(await sendReplyReport(r)).toMatch(/tomorrow/);
    rpc.mockRejectedValueOnce(new Error("offline"));
    expect(await sendReplyReport(r)).toMatch(/did not send/);
  });
});
