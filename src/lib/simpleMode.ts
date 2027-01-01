// Simple mode: the app, and nothing about keys, companies or models.
//
// Someone who brought no key of their own runs on the house's free mode
// (starter-chat, paid by sponsors), so the settings that are about keys and
// models mean nothing to them and are kept out of sight. Anyone with a key
// of their own, an admin, or someone who turned on advanced settings sees
// everything, as before.

import { useSyncExternalStore } from "react";

const KEY = "bw_advanced_settings";
const subs = new Set<() => void>();

function advancedOn(): boolean {
  try { return localStorage.getItem(KEY) === "1"; } catch { return false; }
}

export function setAdvancedSettings(on: boolean): void {
  try { if (on) localStorage.setItem(KEY, "1"); else localStorage.removeItem(KEY); } catch { /* memory only */ }
  subs.forEach((f) => f());
}

export const useAdvancedSettings = (): boolean =>
  useSyncExternalStore((f) => { subs.add(f); return () => { subs.delete(f); }; }, advancedOn, () => false);

export interface OwnKeys { apiKey?: string; geminiApiKey?: string; vercelApiKey?: string; nvidiaKeyLast4?: string }

/** True when the keys-and-models part of the app should stay out of sight. */
export function isSimple(keys: OwnKeys, opts: { admin?: boolean; advanced?: boolean } = {}): boolean {
  if (opts.admin || opts.advanced) return false;
  return !(keys.apiKey || keys.geminiApiKey || keys.vercelApiKey || keys.nvidiaKeyLast4);
}

/** Settings sections about keys and models, which simple mode leaves out. */
export const ADVANCED_SECTIONS: ReadonlySet<string> = new Set(["models", "keys", "images", "permissions", "foundry", "programs"]);
