// starter-chat: a new person's first questions, paid by the house.
//
// Why it can't run up a bill:
//   1. The model, its price and every limit live in public.starter_settings.
//      Nothing the caller sends can change them.
//   2. Before each request the MOST it could cost is set aside in the database,
//      one request at a time (starter_begin). No room under the person's limit
//      or the month's cap: no request.
//   3. Afterwards that is replaced by what the gateway says it cost. When it
//      says nothing, or the person leaves half way, the full amount stands.
//
// Someone with credits (docs/credits/README.md) gets the stronger model they
// bought, on the same terms: the most it could cost is set aside from their
// credits first. Not enough left: free mode, as for everyone.
//
// Errors use nvidia-chat's shape: { error: { message, code } }.

import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { cutShortUsd, heldUsd, isQuestion, realUsd, upstreamBody, usageReader } from "./money.ts";

const UPSTREAM = "https://ai.gateway.lovable.dev/v1/chat/completions";
/** Free mode on the house's own OpenRouter key (starter_settings.upstream). */
const OPENROUTER = "https://openrouter.ai/api/v1/chat/completions";
const MAX_BODY = 6_000_000;

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};
const err = (message: string, code: string, status: number) =>
  new Response(JSON.stringify({ error: { message, code } }), {
    status, headers: { ...corsHeaders, "Content-Type": "application/json" },
  });

serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });
  if (req.method !== "POST") return err("POST only", "bad_request", 405);

  const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
  let usageId: string | null = null;
  let creditId: string | null = null;
  const settle = async (usd: number, failed = false) => {
    if (creditId) {
      const id = creditId;
      creditId = null;
      const { error } = await admin.rpc("credits_settle", { _id: id, _usd: failed ? 0 : usd });
      if (error) console.error("credits_settle:", error.message);
      return;
    }
    if (!usageId) return;
    const id = usageId;
    usageId = null;
    const { error } = await admin.rpc("starter_settle", { _usage_id: id, _usd: usd, _failed: failed });
    if (error) console.error("starter_settle:", error.message);
  };

  try {
    const token = (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
    const { data: { user } } = await admin.auth.getUser(token);
    if (!user) return err("Please sign in again.", "auth", 401);

    const raw = await req.text();
    if (raw.length > MAX_BODY) return err("That is too much to send at once.", "bad_request", 413);
    let body: any = null;
    try { body = JSON.parse(raw); } catch { /* checked below */ }
    if (!Array.isArray(body?.messages) || !body.messages.length) return err("messages are required", "bad_request", 400);

    const { data: rows, error: setErr } = await admin.rpc("starter_model");
    let price = rows?.[0];
    if (setErr || !price) return err("Free questions are not set up.", "server", 503);

    // Which key pays. Neither key ever leaves this function.
    let viaOpenRouter = price.upstream === "openrouter";
    const houseKey = Deno.env.get("OPENROUTER_HOUSE_KEY");

    // Credits first. A database without them answers with an error: free mode.
    const { data: bought } = houseKey ? await admin.rpc("credits_model", { _user_id: user.id }) : { data: null };
    if (bought?.[0]?.model) {
      const most = heldUsd(upstreamBody(body, bought[0].model, [bought[0].model]), bought[0]);
      if (most !== null) creditId = (await admin.rpc("credits_begin", { _user_id: user.id, _usd: most })).data ?? null;
      if (creditId) {
        price = { ...bought[0], upstream: "openrouter", models: [bought[0].model] };
        viaOpenRouter = true;
      }
    }
    const upstreamKey = viaOpenRouter ? houseKey : Deno.env.get("LOVABLE_API_KEY");
    if (!upstreamKey) return err("Free questions are not set up.", "server", 503);
    const send = upstreamBody(body, price.model, viaOpenRouter ? price.models : undefined);
    const held = heldUsd(send, price);
    if (held === null) return err("That is too much to send at once.", "bad_request", 413);
    const { data: begun, error: beginErr } = creditId ? { data: null, error: null } : await admin.rpc("starter_begin", {
      _user_id: user.id, _question: isQuestion(body), _usd: held,
    });
    if (beginErr) return err("Free questions are not set up.", "server", 503);
    if (!creditId && !begun?.[0]?.usage_id) {
      const why = begun?.[0]?.why;
      return why === "used"
        ? err("You have used your free questions.", "credits", 402)
        : why === "day"
          ? err("You've used today's free questions. They come back tomorrow.", "rate_limit", 429)
          : err("The free questions have run out for this month.", "credits", 402);
    }
    usageId = creditId ? null : begun[0].usage_id;

    const upstream = await fetch(viaOpenRouter ? OPENROUTER : UPSTREAM, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${upstreamKey}`, "Content-Type": "application/json",
        ...(viaOpenRouter ? { "HTTP-Referer": "https://bookwormstudio.com", "X-Title": "BookWorm" } : {}),
      },
      body: JSON.stringify(send),
      signal: req.signal,
    });
    if (!upstream.ok || !upstream.body) {
      const text = await upstream.text().catch(() => "");
      console.error("gateway", upstream.status, text.slice(0, 300));
      await settle(0, true);
      if (upstream.status === 429) return err("Too many people are asking right now. Try again in a minute.", "rate_limit", 429);
      // The house's own balance is empty: to the person it is simply over.
      if (upstream.status === 402) return err("The free questions have run out for this month.", "credits", 402);
      return err("I could not answer that. Please try again.", upstream.status === 400 ? "bad_request" : "upstream", 502);
    }

    if (!send.stream) {
      const data = await upstream.json();
      await settle(data?.usage ? realUsd(data.usage, price) : held);
      return new Response(JSON.stringify(data), { headers: { ...corsHeaders, "Content-Type": "application/json" } });
    }

    // Passed through as it arrives; the bill is read on the way past.
    const reader = usageReader();
    if (creditId) {
      // Their own money: stopped half way, they pay for what there was.
      const src = upstream.body.getReader();
      const done = async () => { const u = reader.usage(); await settle(u ? realUsd(u, price) : Math.min(held, cutShortUsd(send, reader.pieces(), price))); };
      return new Response(new ReadableStream<Uint8Array>({
        async pull(out) {
          try {
            const r = await src.read();
            if (r.done) { await done(); out.close(); return; }
            reader.push(r.value);
            out.enqueue(r.value);
          } catch (e) { await done(); out.error(e); }
        },
        async cancel() { await done(); await src.cancel().catch(() => {}); },
      }), { headers: { ...corsHeaders, "Content-Type": "text/event-stream", "Cache-Control": "no-store" } });
    }
    const watched = upstream.body.pipeThrough(new TransformStream<Uint8Array, Uint8Array>({
      transform(chunk, out) { reader.push(chunk); out.enqueue(chunk); },
      async flush() { const u = reader.usage(); await settle(u ? realUsd(u, price) : held); },
    }));
    return new Response(watched, {
      headers: { ...corsHeaders, "Content-Type": "text/event-stream", "Cache-Control": "no-store" },
    });
  } catch (e) {
    // Sent, then cut off: it may have been billed, so the held amount stands.
    if ((e as Error)?.name === "AbortError") return err("Stopped", "network", 499);
    console.error("starter-chat:", (e as Error)?.message);
    return err("I could not answer that. Please try again.", "server", 500);
  }
});
