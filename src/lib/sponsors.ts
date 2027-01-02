// Local sponsors: the businesses that pay for free mode, signed up by the
// admin (no ad network, no tracking script). Shown to people on free mode,
// with a view and a tap counted per day so a sponsor can be shown what they
// got (supabase/migrations/20270102180000_house_free_mode.sql).

import { supabase } from "@/integrations/supabase/client";

/** Off for now (Jan 2027): no sponsor card under Chat and no Sponsors page for
 *  the admin. The tables, pictures and counts stay as they are; set this to
 *  true to bring both back. */
export const SPONSORS_ON: boolean = false;

export interface Sponsor {
  id: string;
  business_name: string;
  headline: string;
  body: string;
  image_path: string | null;
  link_url: string | null;
  active: boolean;
  weight: number;
  starts_on: string | null;
  ends_on: string | null;
}

const SUPABASE_URL = import.meta.env.VITE_SUPABASE_URL ?? "https://ktzaysdkdkocqhewwtnn.supabase.co";
/** Where a sponsor's picture lives: the public "sponsors" bucket, the only
 *  image host of ours the content policy loads. */
export const sponsorImageUrl = (path: string | null): string | null =>
  path && /^[A-Za-z0-9_-][A-Za-z0-9/_.-]*$/.test(path) && !path.includes("..") ? `${SUPABASE_URL}/storage/v1/object/public/sponsors/${path}` : null;

export const safeLink = (url: string | null): string | null => {
  try { return url && new URL(url).protocol === "https:" ? url : null; } catch { return null; }
};

/* eslint-disable @typescript-eslint/no-explicit-any */
const db = supabase as any;

let cache: { at: number; list: Sponsor[] } | null = null;
/** The sponsors running today (the table's own rule decides which). */
export async function activeSponsors(): Promise<Sponsor[]> {
  if (cache && Date.now() - cache.at < 10 * 60_000) return cache.list;
  const { data, error } = await db.from("sponsors").select("*").eq("active", true);
  const list = error ? [] : ((data ?? []) as Sponsor[]);
  cache = { at: Date.now(), list };
  return list;
}

/** One of them, more often the heavier ones. `turn` moves the rotation on. */
export function pickSponsor(list: Sponsor[], turn: number): Sponsor | null {
  if (!list.length) return null;
  const slots: Sponsor[] = [];
  for (const s of [...list].sort((a, b) => a.id.localeCompare(b.id))) for (let i = 0; i < Math.max(1, s.weight); i++) slots.push(s);
  return slots[((turn % slots.length) + slots.length) % slots.length];
}

export const countSponsor = (id: string, tap = false) =>
  db.rpc("sponsor_seen", { _sponsor_id: id, _tap: tap }).then(() => { /* counted */ }, () => { /* counting is best-effort */ });

// ── Admin ──────────────────────────────────────────────────────────────────

export async function allSponsors(): Promise<Sponsor[]> {
  const { data, error } = await db.from("sponsors").select("*").order("created_at", { ascending: false });
  if (error) throw error;
  return (data ?? []) as Sponsor[];
}
export async function saveSponsor(s: Partial<Sponsor> & { business_name: string }): Promise<void> {
  const row = {
    business_name: s.business_name.trim().slice(0, 80),
    headline: (s.headline ?? "").trim().slice(0, 120),
    body: (s.body ?? "").trim().slice(0, 240),
    image_path: s.image_path || null,
    link_url: safeLink(s.link_url ?? null),
    active: s.active ?? true,
    weight: Math.min(10, Math.max(1, Math.round(s.weight ?? 1))),
    starts_on: s.starts_on || null,
    ends_on: s.ends_on || null,
  };
  const { error } = s.id ? await db.from("sponsors").update(row).eq("id", s.id) : await db.from("sponsors").insert(row);
  if (error) throw error;
  cache = null;
}
export async function removeSponsor(id: string): Promise<void> {
  const { error } = await db.from("sponsors").delete().eq("id", id);
  if (error) throw error;
  cache = null;
}
export async function uploadSponsorImage(file: File): Promise<string> {
  const ext = (file.name.split(".").pop() || "png").toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, 5) || "png";
  const path = `${crypto.randomUUID()}.${ext}`;
  const { error } = await supabase.storage.from("sponsors").upload(path, file, { contentType: file.type || undefined, upsert: false });
  if (error) throw error;
  return path;
}
export interface SponsorStats { sponsor_id: string; views: number; taps: number; views_today: number; taps_today: number }
export async function sponsorStats(days = 30): Promise<Map<string, SponsorStats>> {
  const { data, error } = await db.rpc("admin_sponsor_stats", { _days: days });
  if (error) throw error;
  return new Map(((data ?? []) as SponsorStats[]).map((r) => [r.sponsor_id, { ...r, views: Number(r.views), taps: Number(r.taps), views_today: Number(r.views_today), taps_today: Number(r.taps_today) }]));
}
