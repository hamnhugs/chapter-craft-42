// background-ask: one quiet job's question, answered by a free model on the
// house's account (_shared/house-llm.ts). The app says which job it is, never
// which model. Answers in the shape chat does, so the app's usual adapter
// reads it. A 503 "waiting" is not a failure: the job is kept and run later.
//
// { action: "pick" } chooses the free models again, now. Admins only.

import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { jobById } from "../_shared/background-jobs.ts";
import { houseAsk, pickModels, serviceClient } from "../_shared/house-llm.ts";
import { asCompletion } from "../_shared/house-pick.ts";

const MAX_BODY = 400_000;
const MAX_TOKENS = 8_000;
const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });
const err = (message: string, code: string, status: number) => json({ error: { message, code } }, status);

serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });
  if (req.method !== "POST") return err("POST only", "bad_request", 405);
  try {
    const authorization = req.headers.get("authorization") ?? "";
    const caller = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_ANON_KEY")!, { global: { headers: { Authorization: authorization } } });
    const { data: { user } } = await caller.auth.getUser();
    if (!user) return err("Please sign in again.", "auth", 401);

    const raw = await req.text();
    if (raw.length > MAX_BODY) return err("That is too much to send at once.", "bad_request", 413);
    // deno-lint-ignore no-explicit-any
    let body: any = null;
    try { body = JSON.parse(raw); } catch { /* checked below */ }

    if (body?.action === "pick") {
      const { data: admin } = await caller.rpc("is_admin");
      if (admin !== true) return err("Not allowed.", "auth", 403);
      return json(await pickModels(serviceClient()));
    }

    const job = jobById(String(body?.model ?? ""));
    if (!job?.app) return err("There is no such background job.", "bad_request", 400);
    if (!Array.isArray(body.messages) || !body.messages.length) return err("messages are required", "bad_request", 400);

    const a = await houseAsk(serviceClient(), {
      userId: user.id, job: job.id, messages: body.messages,
      maxTokens: Math.min(MAX_TOKENS, Math.max(50, Number(body.max_tokens) || 1000)),
    });
    if (a.state === "off") return err("Background jobs are switched off.", "not_provisioned", 503);
    if (a.state === "waiting") return err(a.message, "waiting", 503);
    return json(asCompletion(a.text, a.model, null, a.finish));
  } catch (e) {
    console.error("background-ask:", (e as Error)?.message);
    return err("That did not work. It will be tried again.", "server", 500);
  }
});
