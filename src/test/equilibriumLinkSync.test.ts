import { describe, expect, it } from "vitest";
import { parseRecord, reconcile, type LinkRecord } from "@/lib/equilibriumLink";

const URL_A = "https://equilibrium-sigma-hazel.vercel.app";
const link = (key: string, at: number): LinkRecord => ({ url: URL_A, key, at });
const off = (at: number): LinkRecord => ({ off: true, at });

describe("the Equilibrium link follows the account", () => {
  it("a phone with nothing takes the account's link", () => {
    expect(reconcile(null, link("eq_desktop1", 5))).toEqual({ adopt: link("eq_desktop1", 5) });
  });
  it("a desktop linked before this existed (no date) copies its link up", () => {
    const old = parseRecord({ url: URL_A, key: "eq_desktop1" });
    expect(old).toEqual(link("eq_desktop1", 0));
    expect(reconcile(old, null)).toEqual({ push: old });
  });
  it("does nothing when both agree, or when there is nothing anywhere", () => {
    expect(reconcile(link("eq_desktop1", 1), link("eq_desktop1", 9))).toEqual({});
    expect(reconcile(null, null)).toEqual({});
    expect(reconcile(off(3), null)).toEqual({});
    expect(reconcile(null, off(3))).toEqual({});
  });
  it("the newer one wins, either way", () => {
    expect(reconcile(link("eq_older111", 1), link("eq_newer111", 2))).toEqual({ adopt: link("eq_newer111", 2) });
    expect(reconcile(link("eq_newer111", 2), link("eq_older111", 1))).toEqual({ push: link("eq_newer111", 2) });
  });
  it("an unlink travels, and a later relink beats it", () => {
    expect(reconcile(link("eq_desktop1", 1), off(2))).toEqual({ adopt: off(2) });
    expect(reconcile(link("eq_desktop1", 3), off(2))).toEqual({ push: link("eq_desktop1", 3) });
    expect(reconcile(off(4), link("eq_desktop1", 3))).toEqual({ push: off(4) });
  });
  it("refuses an account record pointing anywhere but Equilibrium", () => {
    expect(parseRecord({ url: "https://evil.example", key: "eq_desktop1", at: 1 })).toBeNull();
    expect(parseRecord({ url: URL_A, key: "nope", at: 1 })).toBeNull();
    expect(parseRecord("x")).toBeNull();
  });
});
