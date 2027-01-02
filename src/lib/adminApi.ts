import { supabase } from "@/integrations/supabase/client";

// The admin signs in with a friendly username; internally it maps to a
// dedicated Supabase Auth account. The password is verified server-side by
// Supabase (hashed) — it is never compared in client code.
export const ADMIN_USERNAME = "bvprivate";
const ADMIN_EMAIL = "bvprivate@admin.local";

export interface AdminUserRow {
  id: string;
  email: string | null;
  created_at: string;
  last_sign_in_at: string | null;
  selected_model: string | null;
  deep_research_model: string | null;
  voice_model: string | null;
  wiki_model: string | null;
  /** Whether a key is saved. The keys themselves never reach this page. */
  has_openrouter_key: boolean;
  has_inworld_key: boolean;
  has_burplexity_token: boolean;
  is_admin: boolean;
  visits_total: number;
  visits_today: number;
  last_seen: string | null;
  plan: string | null;
  subscribed: boolean;
  granted_by_admin_id: string | null;
  subscription_end: string | null;
}

export async function adminGrantLifetime(userId: string, note?: string): Promise<void> {
  const { error } = await supabase.rpc("admin_grant_lifetime" as any, {
    _user_id: userId,
    _note: note ?? null,
  } as any);
  if (error) throw error;
}

export async function adminRevokeLifetime(userId: string): Promise<void> {
  const { error } = await supabase.rpc("admin_revoke_lifetime" as any, {
    _user_id: userId,
  } as any);
  if (error) throw error;
}

export interface AdminSettingsUpdate {
  selectedModel?: string | null;
  deepResearchModel?: string | null;
  voiceModel?: string | null;
  wikiModel?: string | null;
}

export interface DailyVisit {
  day: string;
  visits: number;
}

/** Returns true if the CURRENT session belongs to an admin (server-checked). */
export async function checkIsAdmin(): Promise<boolean> {
  const { data, error } = await supabase.rpc("is_admin" as any);
  if (error) {
    console.warn("is_admin check failed:", error.message);
    return false;
  }
  return !!data;
}

/** Sign in as the admin. Throws on bad credentials or non-admin account. */
export async function signInAsAdmin(username: string, password: string): Promise<void> {
  if (username.trim().toLowerCase() !== ADMIN_USERNAME) {
    throw new Error("Invalid username or password");
  }
  const { error } = await supabase.auth.signInWithPassword({
    email: ADMIN_EMAIL,
    password,
  });
  if (error) throw new Error("Invalid username or password");

  const ok = await checkIsAdmin();
  if (!ok) {
    await supabase.auth.signOut();
    throw new Error("This account does not have admin access");
  }
}

export async function fetchAdminUsers(): Promise<AdminUserRow[]> {
  const { data, error } = await supabase.rpc("admin_list_users" as any);
  if (error) throw error;
  // A database without migration 20261231120000 still sends the keys. They are
  // turned into yes or no here, before anything else can hold on to them.
  return ((data || []) as unknown as Record<string, unknown>[]).map(
    ({ openrouter_api_key, inworld_api_key, burplexity_api_token, ...row }) => ({
      ...row,
      has_openrouter_key: !!(row.has_openrouter_key ?? openrouter_api_key),
      has_inworld_key: !!(row.has_inworld_key ?? inworld_api_key),
      has_burplexity_token: !!(row.has_burplexity_token ?? burplexity_api_token),
    }) as unknown as AdminUserRow,
  );
}

export async function adminUpdateUserSettings(
  userId: string,
  fields: AdminSettingsUpdate
): Promise<void> {
  const { error } = await supabase.rpc("admin_update_user_settings" as any, {
    _user_id: userId,
    _selected_model: fields.selectedModel ?? null,
    _deep_research_model: fields.deepResearchModel ?? null,
    _voice_model: fields.voiceModel ?? null,
    _wiki_model: fields.wikiModel ?? null,
  } as any);
  if (error) throw error;
}

export async function adminDeleteUser(userId: string): Promise<void> {
  const { error } = await supabase.rpc("admin_delete_user" as any, {
    _user_id: userId,
  } as any);
  if (error) throw error;
}

export async function fetchUserDailyVisits(
  userId: string,
  days = 30
): Promise<DailyVisit[]> {
  const { data, error } = await supabase.rpc("admin_user_daily_visits" as any, {
    _user_id: userId,
    _days: days,
  } as any);
  if (error) throw error;
  return (data || []) as unknown as DailyVisit[];
}

// ── The free first questions, and the contact form ─────────────────────────

export interface AdminStarter { enabled: boolean; questions_each: number; usd_month: number; spent_month: number; people: number; questions: number }
export interface ContactMessage { id: string; created_at: string; email: string; message: string; done: boolean }

const call = async (fn: string, args?: Record<string, unknown>) => {
  const { data, error } = await supabase.rpc(fn as any, args as any);
  if (error) throw error;
  return data as unknown;
};

export async function fetchAdminStarter(): Promise<AdminStarter | null> {
  const row = ((await call("admin_starter")) as Record<string, unknown>[] | null)?.[0];
  return row ? {
    enabled: !!row.enabled, questions_each: Number(row.questions_each), usd_month: Number(row.usd_month),
    spent_month: Number(row.spent_month), people: Number(row.people), questions: Number(row.questions),
  } : null;
}
export const saveAdminStarter = (enabled: boolean, questionsEach: number, usdMonth: number) =>
  call("admin_starter_save", { _enabled: enabled, _questions_each: questionsEach, _usd_month: usdMonth });
export const fetchContactMessages = async () => ((await call("admin_contact_messages")) ?? []) as ContactMessage[];
export const markContactDone = (id: string, done: boolean) => call("admin_contact_done", { _id: id, _done: done });

// ── Free mode on the house key, paid by sponsors ────────────────────────────

export interface AdminFreeMode {
  ongoing: boolean; questions_day: number; usd_day_each: number; upstream: "gateway" | "openrouter";
  models: string[]; price_in: number; price_out: number; spent_today: number; people_today: number;
}
export async function fetchAdminFreeMode(): Promise<AdminFreeMode | null> {
  const r = ((await call("admin_free_mode")) as Record<string, unknown>[] | null)?.[0];
  return r ? {
    ongoing: !!r.ongoing, questions_day: Number(r.questions_day), usd_day_each: Number(r.usd_day_each),
    upstream: r.upstream === "openrouter" ? "openrouter" : "gateway", models: Array.isArray(r.models) ? (r.models as string[]) : [],
    price_in: Number(r.price_in), price_out: Number(r.price_out), spent_today: Number(r.spent_today), people_today: Number(r.people_today),
  } : null;
}
export const saveAdminFreeMode = (f: Omit<AdminFreeMode, "spent_today" | "people_today">) =>
  call("admin_free_mode_save", {
    _ongoing: f.ongoing, _questions_day: f.questions_day, _usd_day_each: f.usd_day_each,
    _upstream: f.upstream, _models: f.models, _price_in: f.price_in, _price_out: f.price_out,
  });

// ── Background jobs on free models ──────────────────────────────────────────

export interface BackgroundModel {
  provider: "openrouter" | "gemini" | "nvidia"; model: string; label: string; rank: number; score: number | null;
  vision: boolean; resting_until: string | null; last_ok_at: string | null; last_error: string | null;
}
export interface BackgroundJobState {
  today: number; waiting: number; last_at: string | null; last_model: string | null;
  failed_at: string | null; failed_why: string | null; failed_status: string | null; next_try_at: string | null;
}
export interface AdminBackground {
  settings: { enabled: boolean; picker_model: string; per_person: number; per_day: number; picked_at: string | null; pick_notes: string; ticked_at: string | null };
  models: BackgroundModel[];
  jobs: Record<string, BackgroundJobState>;
}
export const fetchAdminBackground = async () => (await call("admin_background")) as AdminBackground | null;
export const saveAdminBackground = (s: AdminBackground["settings"]) =>
  call("admin_background_save", { _enabled: s.enabled, _picker_model: s.picker_model.trim(), _per_person: s.per_person, _per_day: s.per_day });
/** Choose the free models again, now. */
export async function pickBackgroundModels(): Promise<{ kept: string[]; notes: string[] }> {
  const { data, error } = await supabase.functions.invoke("background-ask", { body: { action: "pick" } });
  if (error || !data) throw new Error("The models could not be chosen. Is background-ask deployed?");
  return data as { kept: string[]; notes: string[] };
}

// ── Credit packs ────────────────────────────────────────────────────────────

export interface AdminCredits {
  enabled: boolean; price_cents: number; pack_usd: number; model: string; price_in: number; price_out: number;
  packs: number; owed: number;
}
export async function fetchAdminCredits(): Promise<AdminCredits | null> {
  const r = (await call("admin_credits")) as Record<string, unknown> | null;
  return r ? {
    enabled: !!r.enabled, price_cents: Number(r.price_cents), pack_usd: Number(r.pack_usd), model: String(r.model ?? ""),
    price_in: Number(r.price_in), price_out: Number(r.price_out), packs: Number(r.packs), owed: Number(r.owed),
  } : null;
}
export const saveAdminCredits = (c: AdminCredits) =>
  call("admin_credits_save", { _enabled: c.enabled, _price_cents: c.price_cents, _pack_usd: c.pack_usd, _model: c.model, _price_in: c.price_in, _price_out: c.price_out });
