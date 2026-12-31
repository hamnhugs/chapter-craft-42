import { supabase } from "@/integrations/supabase/client";

/** The most the database takes in one message (…_front_door.sql). */
const LIMIT = 4000;

export function reportText(r: { reply: string; why: string; model: string }): string {
  const head = `Reported reply (${r.model || "unknown model"})\nWhat is wrong: ${r.why.trim() || "not said"}\n\n`;
  return head + r.reply.slice(0, LIMIT - head.length);
}

/** Goes to the same place as the contact form: Admin → Messages. Gives back
 *  what went wrong, in words for the person, or null. */
export async function sendReplyReport(r: { email: string; reply: string; why: string; model: string }): Promise<string | null> {
  try {
    const { error } = await supabase.rpc("send_contact_message" as never, { _email: r.email, _message: reportText(r) } as never);
    if (!error) return null;
    if (error.code === "54000") return "Too many messages today. Please try again tomorrow.";
    console.warn("[report]", error);
  } catch (e) { console.warn("[report]", e); }
  return "That did not send. Please try again later.";
}
