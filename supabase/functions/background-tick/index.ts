// background-tick: the heartbeat, every five minutes from pg_cron
// (migration 20270103120000). Chooses the free models once a day, and runs
// the jobs nobody could answer before.
//
// verify_jwt is off in config.toml: no person calls this. The token the
// database made for itself is the way in, compared without an early exit.

import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { pickModels, runWaiting, serviceClient } from "../_shared/house-llm.ts";

const DAY_MS = 20 * 60 * 60_000;
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
function same(a: string, b: string): boolean {
  if (!a || a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}

serve(async (req) => {
  const admin = serviceClient();
  const { data: s } = await admin.from("background_settings").select("enabled, picked_at, tick_token").maybeSingle();
  if (!s || !same(req.headers.get("x-tick-token") ?? "", s.tick_token)) return json({ error: "not allowed" }, 401);
  if (!s.enabled) return json({ off: true });
  try {
    let picked: string[] | undefined;
    const from = Date.now();
    if (!s.picked_at || Date.now() - Date.parse(s.picked_at) > DAY_MS) picked = (await pickModels(admin)).kept;
    const done = await runWaiting(admin, 110_000 - (Date.now() - from));
    await admin.rpc("background_ticked");
    return json({ picked, done });
  } catch (e) {
    console.error("background-tick:", (e as Error)?.message);
    return json({ error: "failed" }, 500);
  }
});
