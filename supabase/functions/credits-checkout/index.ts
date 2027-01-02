// credits-checkout: one button, one pack of credits, no subscription.
//
// TEST PAYMENTS ONLY. It reads its own secret, STRIPE_TEST_SECRET_KEY, and
// refuses anything that isn't a Stripe test key, so no real card can be
// charged from here. Going live is a change to this file, on purpose.
//
//   { action: "buy" }      → { url } of Stripe's page
//   { action: "check" }    → adds every paid pack not counted yet
//   { action: "pretend" }  → a pack without Stripe, for an admin to try it
//
// Paid packs are read back from Stripe, never believed from the browser, and
// each payment counts once (credit_ledger.ref).

import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import Stripe from "https://esm.sh/stripe@14.21.0";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });

/** Where Stripe sends people back to: our own sites, never a stranger's. */
const HOME = "https://bookwormstudio.com";
const homeOf = (origin: string | null) =>
  origin && /^https:\/\/((www\.)?bookwormstudio\.com|[a-z0-9-]+\.vercel\.app)$|^http:\/\/localhost:\d+$/.test(origin) ? origin : HOME;

serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "POST only" }, 405);
  try {
    const caller = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_ANON_KEY")!, { global: { headers: { Authorization: req.headers.get("authorization") ?? "" } } });
    const { data: { user } } = await caller.auth.getUser();
    if (!user) return json({ error: "Please sign in again." }, 401);
    const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
    const { action } = await req.json().catch(() => ({}));

    if (action === "pretend") {
      const { data: admin } = await caller.rpc("is_admin");
      if (admin !== true) return json({ error: "Not allowed." }, 403);
      const { error } = await db.rpc("credits_add", { _user_id: user.id, _ref: `pretend:${crypto.randomUUID()}`, _kind: "pretend" });
      if (error) throw new Error(error.message);
      return json({ added: 1 });
    }

    const { data: now, error: off } = await caller.rpc("credits_status");
    if (off || !now?.enabled) return json({ error: "Credits are not switched on yet." }, 503);
    const key = Deno.env.get("STRIPE_TEST_SECRET_KEY") ?? "";
    if (!/^(sk|rk)_test_/.test(key)) return json({ error: "Payments are not set up yet." }, 503);
    const stripe = new Stripe(key, { apiVersion: "2023-10-16" });

    if (action === "buy") {
      if (!user.email) return json({ error: "Your account has no email address to send the receipt to." }, 400);
      const home = homeOf(req.headers.get("origin"));
      const known = await stripe.customers.list({ email: user.email, limit: 1 });
      const session = await stripe.checkout.sessions.create({
        mode: "payment",
        ...(known.data[0] ? { customer: known.data[0].id } : { customer_email: user.email, customer_creation: "always" as const }),
        line_items: [{
          quantity: 1,
          price_data: {
            currency: "usd", unit_amount: now.price_cents,
            product_data: { name: "BookWorm credits", description: "Used up as you chat. No subscription, and they don't run out with time." },
          },
        }],
        client_reference_id: user.id,
        metadata: { user_id: user.id, product: "credits" },
        success_url: `${home}/#/payment-success?credits=1`,
        cancel_url: `${home}/#/`,
      });
      return json({ url: session.url });
    }

    if (action === "check") {
      let added = 0;
      const people = user.email ? (await stripe.customers.list({ email: user.email, limit: 5 })).data : [];
      for (const c of people) {
        for (const s of (await stripe.checkout.sessions.list({ customer: c.id, limit: 100 })).data) {
          if (s.livemode || s.payment_status !== "paid" || s.metadata?.product !== "credits" || s.client_reference_id !== user.id) continue;
          const { data, error } = await db.rpc("credits_add", { _user_id: user.id, _ref: s.id });
          if (error) throw new Error(error.message);
          if (data === true) added++;
        }
      }
      return json({ added });
    }
    return json({ error: "Nothing to do." }, 400);
  } catch (e) {
    console.error("credits-checkout:", (e as Error)?.message);
    return json({ error: "That did not work. Please try again." }, 500);
  }
});
