import { describe, expect, it } from "vitest";
import { AUTO_APPROVE, autoApproveOn, stillAsks } from "@/lib/foundryAuto";
import { PERMISSION_GROUPS } from "@/lib/toolPermissions";

const p = (o: object = {}, m: object = {}) => ({ manifest: { network: "none", secrets: [] as string[], ...m }, version: 1, verdict: "passed", fingerprint: "f", ...o });
describe("saved and approved by itself", () => {
  it("is off unless switched on", () => {
    expect(autoApproveOn({})).toBe(false); expect(autoApproveOn(undefined)).toBe(false);
    expect(autoApproveOn({ [AUTO_APPROVE]: true })).toBe(true);
    // Not among the "allow all" switches.
    expect(PERMISSION_GROUPS.flatMap((g) => g.items).some((i) => i.id === AUTO_APPROVE)).toBe(false);
  });
  it("goes ahead with an ordinary one, new or changed, checked or not", () => {
    for (const x of [p(), p({ version: 4 }), p({ verdict: null }), p({ verdict: "inconclusive" }), p({}, { network: "allowlist" }), p({}, { secrets: ["KEY"] }), p({}, { persist: true })]) expect(stillAsks(x)).toBe(null);
  });
  it("leaves the risky ones to the person", () => {
    expect(stillAsks(p({}, { network: "allowlist", secrets: ["KEY"] }))).toMatch(/secret/);
    expect(stillAsks(p({ verdict: "failed" }))).toMatch(/checks/);
    expect(stillAsks(p({ version: 2 }, { persist: true }))).toMatch(/data/);
    expect(stillAsks(p({ fingerprint: null }))).toMatch(/pinned/);
  });
});
