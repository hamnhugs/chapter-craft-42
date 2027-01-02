// Background jobs on the house's own free accounts.
//
//   houseAsk   one question, answered by the best free model that is awake:
//              OpenRouter's free models, then Gemini, then NVIDIA. Nobody
//              free? The job is kept and tried again until somebody is.
//   pickModels once a day: which free models are good right now.
//
// Keys are server secrets and never leave here: OPENROUTER_HOUSE_KEY,
// GEMINI_HOUSE_KEY (or GEMINI_API_KEY), NVIDIA_HOUSE_KEY. Any one is enough.
// Switched on by the admin (background_settings.enabled). While it is off,
// houseAsk answers "off" and the caller does what it always did.

// deno-lint-ignore-file no-explicit-any
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import {
  ANY_FREE, asCompletion, geminiCandidates, isFree, jsonIn, keepBest, nvidiaCandidates, openrouterCandidates, pickPrompt,
  plainBody, readPick, restAfter, withoutThinking, type Candidate, type HouseProvider,
} from "./house-pick.ts";

const URLS: Record<HouseProvider, string> = {
  openrouter: "https://openrouter.ai/api/v1/chat/completions",
  gemini: "https://generativelanguage.googleapis.com/v1beta/openai/chat/completions",
  nvidia: "https://integrate.api.nvidia.com/v1/chat/completions",
};
export const houseKey = (p: HouseProvider): string =>
  (p === "openrouter" ? Deno.env.get("OPENROUTER_HOUSE_KEY")
    : p === "gemini" ? Deno.env.get("GEMINI_HOUSE_KEY") || Deno.env.get("GEMINI_API_KEY")
    : Deno.env.get("NVIDIA_HOUSE_KEY")) ?? "";

export const serviceClient = () =>
  createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });

/** A function may run for about 150 seconds. */
const BUDGET_MS = 110_000;
const EACH_MS = 55_000;
/** A longer job is not kept: the app asks again itself. */
const KEEP_CHARS = 400_000;

export const WAITING = "Every free model is busy right now. This will run by itself as soon as one is free.";

type Said = { ok: true; text: string; finish: string } | { ok: false; status: number; body: string };

async function callModel(provider: HouseProvider, model: string, messages: unknown[], maxTokens: number, json: boolean, ms: number): Promise<Said> {
  // The picker alone may be a paid model; it does not come through here.
  if (!isFree(provider, model)) return { ok: false, status: 400, body: "not a free model" };
  return await post(provider, model, messages, maxTokens, json, ms);
}

async function post(provider: HouseProvider, model: string, messages: unknown[], maxTokens: number, json: boolean, ms: number): Promise<Said> {
  const send = (strict: boolean) => fetch(URLS[provider], {
    method: "POST",
    headers: {
      Authorization: `Bearer ${houseKey(provider)}`, "Content-Type": "application/json",
      ...(provider === "openrouter" ? { "HTTP-Referer": "https://bookwormstudio.com", "X-Title": "BookWorm" } : {}),
    },
    body: JSON.stringify({
      model, messages, temperature: 0.2,
      // Room for a model that thinks before it answers.
      max_tokens: maxTokens + 2000,
      ...(provider === "openrouter" ? { reasoning: { effort: "low" } } : provider === "gemini" ? { reasoning_effort: "low" } : {}),
      ...(strict ? { response_format: { type: "json_object" } } : {}),
    }),
    signal: AbortSignal.timeout(ms),
  });
  try {
    let res = await send(json);
    let raw = await res.text();
    // Some free hosts refuse response_format; the words already ask for JSON.
    if (res.status === 400 && json) { res = await send(false); raw = await res.text(); }
    if (!res.ok) return { ok: false, status: res.status, body: raw.slice(0, 600) };
    const data = JSON.parse(raw);
    if (data?.error) return { ok: false, status: Number(data.error.code) || 502, body: String(data.error.message ?? "").slice(0, 600) };
    const choice = data?.choices?.[0];
    const text = withoutThinking(String(choice?.message?.content ?? ""));
    if (!text) return { ok: false, status: 502, body: "an empty answer" };
    return { ok: true, text, finish: choice?.finish_reason === "length" ? "length" : "stop" };
  } catch (e) {
    return { ok: false, status: 504, body: (e as Error)?.name === "TimeoutError" ? "no answer in time" : String((e as Error)?.message ?? e).slice(0, 200) };
  }
}

interface Row { provider: HouseProvider; model: string; vision: boolean }
async function awake(admin: any, vision: boolean): Promise<Row[]> {
  const { data } = await admin.from("background_models").select("provider, model, vision, rank, resting_until").order("rank");
  const now = Date.now();
  return ((data ?? []) as (Row & { resting_until: string | null })[])
    .filter((m) => houseKey(m.provider) && (!vision || m.vision) && (!m.resting_until || Date.parse(m.resting_until) <= now));
}

/** Ask them one after another until one gives an answer that will do. */
async function ladder(admin: any, q: { messages: unknown[]; maxTokens: number; vision: boolean; json: boolean; accept?: (text: string) => boolean }, budget = BUDGET_MS) {
  const until = Date.now() + budget;
  const out = new Set<HouseProvider>();
  const up = await awake(admin, q.vision);
  let last = "every free model is resting, or none is set up";
  for (const m of up) {
    const left = until - Date.now();
    if (left < 5_000) { last = "ran out of time"; break; }
    if (out.has(m.provider)) continue;
    const said = await callModel(m.provider, m.model, q.messages, q.maxTokens, q.json, Math.min(EACH_MS, left));
    if (said.ok && (q.accept ? q.accept(said.text) : !q.json || jsonIn(said.text) !== null)) {
      await admin.rpc("background_model_ok", { _provider: m.provider, _model: m.model });
      return { ok: true as const, text: said.text, model: m.model, finish: said.finish };
    }
    last = said.ok ? `${m.model}: not the answer that was asked for` : `${m.model}: ${said.status} ${said.body}`;
    const rest = said.ok ? { seconds: 120, all: false } : restAfter(said.status, said.body);
    if (rest.all) out.add(m.provider);
    await admin.rpc("background_model_rest", { _provider: m.provider, _model: rest.all ? null : m.model, _seconds: rest.seconds, _error: last.slice(0, 300) });
  }
  return { ok: false as const, error: last };
}

export type HouseAnswer =
  | { state: "off" }
  | { state: "ok"; text: string; model: string; finish: string }
  | { state: "waiting"; message: string };

async function digest(text: string): Promise<string> {
  const b = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text)));
  return Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");
}

export interface HouseQuestion {
  userId: string;
  job: string;
  messages: unknown[];
  maxTokens: number;
  vision?: boolean;
  json?: boolean;
  /** Is this an answer the job can use? A "no" asks the next model. */
  accept?: (text: string) => boolean;
}

/** Never throws for want of a model. */
export async function houseAsk(admin: any, q: HouseQuestion): Promise<HouseAnswer> {
  const asked = JSON.stringify([q.job, q.messages, q.maxTokens]);
  const { data, error } = await admin.rpc("background_begin", { _user_id: q.userId, _job: q.job, _hash: await digest(asked) });
  const b = (Array.isArray(data) ? data[0] : data) as { state: string; run_id: string | null; result: string | null; model: string | null } | undefined;
  // An older database, or switched off.
  if (error || !b || b.state === "off") return { state: "off" };
  if (b.state === "ready" && b.result) return { state: "ok", text: b.result, model: b.model ?? "", finish: "stop" };
  if (b.state !== "go" || !b.run_id) return { state: "waiting", message: b.state === "waiting" ? WAITING : "Today's free background work is used up. This carries on tomorrow." };
  let said: Awaited<ReturnType<typeof ladder>>;
  try {
    await pickIfNever(admin);
    said = await ladder(admin, { messages: q.messages, maxTokens: q.maxTokens, vision: !!q.vision, json: !!q.json, accept: q.accept });
  } catch (e) { said = { ok: false, error: String((e as Error)?.message ?? e) }; }
  const payload = !said.ok && asked.length <= KEEP_CHARS ? { messages: q.messages, maxTokens: q.maxTokens, vision: !!q.vision, json: !!q.json } : null;
  await admin.rpc("background_settle", { _run_id: b.run_id, _ok: said.ok, _model: said.ok ? said.model : null, _error: said.ok ? null : said.error.slice(0, 500), _payload: payload, _result: null });
  return said.ok ? { state: "ok", text: said.text, model: said.model, finish: said.finish } : { state: "waiting", message: WAITING };
}

/** For functions written against the OpenAI shape: the same request body, and
 *  the same answer back. Null: switched off, use your own way. */
export async function houseFetch(userId: string, job: string, body: any, opts: { vision?: boolean; accept?: (json: any) => boolean } = {}): Promise<Response | null> {
  const { messages, tool, json } = plainBody(body);
  const a = await houseAsk(serviceClient(), {
    userId, job, messages, maxTokens: Number(body?.max_tokens) || 2000, vision: opts.vision, json,
    accept: json ? (t) => { const j = jsonIn(t); return j !== null && (opts.accept?.(j) ?? true); } : undefined,
  });
  if (a.state === "off") return null;
  const reply = (status: number, o: unknown) => new Response(JSON.stringify(o), { status, headers: { "Content-Type": "application/json" } });
  return a.state === "ok" ? reply(200, asCompletion(a.text, a.model, tool, a.finish)) : reply(503, { error: { message: a.message, code: "waiting" } });
}

// ── Trying again ────────────────────────────────────────────────────────────

/** Jobs nobody could answer, run now. Their answers wait for the app to ask
 *  the same thing again. */
export async function runWaiting(admin: any, ms: number): Promise<number> {
  const until = Date.now() + ms;
  let done = 0;
  while (until - Date.now() > 20_000) {
    const { data } = await admin.rpc("background_take");
    const r = (Array.isArray(data) ? data[0] : data) as { run_id: string; payload: any } | undefined;
    if (!r?.run_id) break;
    const p = r.payload ?? {};
    const said = await ladder(admin, { messages: p.messages ?? [], maxTokens: Number(p.maxTokens) || 1000, vision: !!p.vision, json: !!p.json }, until - Date.now() - 5_000)
      .catch((e) => ({ ok: false as const, error: String((e as Error)?.message ?? e) }));
    await admin.rpc("background_settle", { _run_id: r.run_id, _ok: said.ok, _model: said.ok ? said.model : null, _error: said.ok ? null : said.error.slice(0, 500), _payload: null, _result: said.ok ? said.text : null });
    if (!said.ok) break; // nobody is awake: the rest would fail the same way
    done += 1;
  }
  return done;
}

// ── Choosing ────────────────────────────────────────────────────────────────

const list = async (url: string, headers: Record<string, string> = {}): Promise<any> => {
  const res = await fetch(url, { headers, signal: AbortSignal.timeout(20_000) });
  if (!res.ok) throw new Error(`${new URL(url).hostname} answered ${res.status}`);
  return await res.json();
};

/** The day's models: every free one, ranked, tried, saved. What can't be
 *  read today keeps yesterday's choice. */
export async function pickModels(admin: any): Promise<{ kept: string[]; notes: string[] }> {
  const notes: string[] = [];
  const kept: Candidate[] = [];
  const { data: s } = await admin.from("background_settings").select("picker_model").maybeSingle();

  if (houseKey("openrouter")) {
    try {
      const all = openrouterCandidates((await list("https://openrouter.ai/api/v1/models"))?.data ?? []);
      let picked: string[] = [];
      if (all.length > 1) {
        const ask = pickPrompt(all.slice(0, 40));
        const messages = [{ role: "system", content: ask.system }, { role: "user", content: ask.user }];
        // The admin's picker may cost a fraction of a cent a day. With none
        // chosen, or when it fails, the smartest free ones choose.
        for (const m of [s?.picker_model, all[0].model, all[1].model].filter(Boolean) as string[]) {
          const said = await post("openrouter", m, messages, 600, false, 45_000);
          picked = said.ok ? readPick(said.text, all) : [];
          if (picked.length) { notes.push(`ranked by ${m}`); break; }
          notes.push(`${m} could not rank them`);
        }
      }
      const best = keepBest(all, picked);
      // A model that is gone answers 404 here instead of in the middle of a job.
      const tried = await Promise.all(best.map((c) => callModel("openrouter", c.model, [{ role: "user", content: 'Reply with only this JSON: {"ready":true}' }], 50, false, 30_000)));
      best.forEach((c, i) => {
        const r = tried[i];
        if (r.ok || (r.status !== 404 && r.status !== 400 && r.status !== 403)) kept.push(c); else notes.push(`${c.model} does not answer`);
      });
      kept.push({ provider: "openrouter", model: ANY_FREE, label: "OpenRouter's free pick", score: null, vision: false });
    } catch (e) { notes.push(`OpenRouter: ${(e as Error).message}`); }
  }
  if (houseKey("gemini")) {
    try { kept.push(...geminiCandidates((await list(`https://generativelanguage.googleapis.com/v1beta/models?pageSize=200`, { "x-goog-api-key": houseKey("gemini") }))?.models ?? [])); }
    catch (e) { notes.push(`Gemini: ${(e as Error).message}`); }
  }
  if (houseKey("nvidia")) {
    try { kept.push(...nvidiaCandidates((await list("https://integrate.api.nvidia.com/v1/models", { Authorization: `Bearer ${houseKey("nvidia")}` }))?.data ?? [])); }
    catch (e) { notes.push(`NVIDIA: ${(e as Error).message}`); }
  }
  if (!["openrouter", "gemini", "nvidia"].some((p) => houseKey(p as HouseProvider))) notes.push("no key is set: add OPENROUTER_HOUSE_KEY, GEMINI_HOUSE_KEY or NVIDIA_HOUSE_KEY");
  await admin.rpc("background_models_save", { _models: kept.map((c, rank) => ({ ...c, rank })), _notes: notes.join("; ").slice(0, 500) });
  return { kept: kept.map((c) => c.model), notes };
}

async function pickIfNever(admin: any): Promise<void> {
  const { count } = await admin.from("background_models").select("model", { count: "exact", head: true });
  if (!count) await pickModels(admin);
}
