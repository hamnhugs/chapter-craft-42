// mail-note: a mail from the script in someone's own Gmail, saved as a note.
//
// No session: the script proves itself with a key only it holds (the database
// keeps its fingerprint). Then, in the database and in one go: switched on,
// from an address on the list, really from there, and the secret code in the
// subject. What it says is stored as text. Nothing here reads it for orders.

import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { senderOf, titleOf, wordsOf } from "../_shared/mail-note.ts";

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
const MAX = 400_000;

serve(async (req) => {
  if (req.method !== "POST") return json({ state: "bad" }, 405);
  try {
    if (Number(req.headers.get("content-length") ?? 0) > MAX) return json({ state: "bad" }, 413);
    const raw = await req.text();
    if (raw.length > MAX) return json({ state: "bad" }, 413);
    // deno-lint-ignore no-explicit-any
    let b: any = null;
    try { b = JSON.parse(raw); } catch { /* checked below */ }
    const key = String(b?.key ?? ""), id = String(b?.id ?? "").trim(), from = senderOf(b?.from), code = String(b?.code ?? "");
    if (key.length < 40 || key.length > 200 || !id || !from) return json({ state: "bad" }, 400);
    const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
    const { data, error } = await db.rpc("mail_notes_take", {
      _key: key, _message_id: id.slice(0, 200), _from: from, _proven: b.proven === true,
      _subject: String(b.subject ?? "").slice(0, 1000), _title: titleOf(b.subject, code), _content: wordsOf(b.text, code),
    });
    if (error) throw new Error(error.message);
    const state = String(data?.state ?? "bad");
    return json({ state }, state === "unknown" ? 403 : 200);
  } catch (e) {
    // The script keeps the mail and tries again in five minutes.
    console.error("mail-note:", (e as Error)?.message);
    return json({ state: "error" }, 500);
  }
});
