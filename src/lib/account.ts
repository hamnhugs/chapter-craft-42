// The account itself: a forgotten password, and leaving for good.
import { createClient } from "@supabase/supabase-js";
import { chatCopy } from "@/lib/chatKeep";
import { supabase } from "@/integrations/supabase/client";

const SUPABASE_URL = import.meta.env.VITE_SUPABASE_URL ?? "https://ktzaysdkdkocqhewwtnn.supabase.co";
const SUPABASE_ANON_KEY = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY ?? "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Imt0emF5c2RrZGtvY3FoZXd3dG5uIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NzE3MDc5NTMsImV4cCI6MjA4NzI4Mzk1M30.Kql1cXJFJ1Me2XKQj0Jkf1G-iKHiUbc0GB_24NOfsP0";

/** ?reset=1: signed in by a "forgot password" link, a new password is due. */
export const passwordReset = {
  due: () => /[?&]reset=1\b/.test(window.location.search),
  done: () => window.history.replaceState(null, "", `${window.location.pathname}${window.location.hash}`),
};

/** Email a link. Returns what went wrong, in words for a person, or null.
 *  The app's own client can only finish a link in the browser that asked for it
 *  (PKCE), and an email is often opened somewhere else: the Android app hands
 *  links to Chrome. So the link is asked for by a client without that rule. */
export async function sendPasswordReset(email: string): Promise<string | null> {
  const once = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
    auth: { flowType: "implicit", persistSession: false, autoRefreshToken: false, detectSessionInUrl: false, storageKey: "cc-reset" },
  });
  const { error } = await once.auth.resetPasswordForEmail(email.trim(), { redirectTo: `${window.location.origin}/?reset=1` });
  if (!error) return null;
  return error.status === 429 ? "Please wait a minute and try again." : "Please check the address and try again.";
}

/** Every place a person's files are kept, each under a folder named by their id. */
const BUCKETS = ["book-pdfs", "book-covers", "generated-images", "generated-videos", "generated-splats"];

async function filesUnder(bucket: string, folder: string): Promise<string[]> {
  const out: string[] = [];
  for (let offset = 0; ; offset += 1000) {
    const { data, error } = await supabase.storage.from(bucket).list(folder, { limit: 1000, offset });
    if (error) throw error;
    for (const f of data ?? []) {
      const path = `${folder}/${f.name}`;
      if (f.id) out.push(path);
      else out.push(...(await filesUnder(bucket, path))); // a folder has no id
    }
    if ((data ?? []).length < 1000) return out;
  }
}

/** Delete everything, for good. Files first, while the account can still reach
 *  them; the account and every row last. Throws with words for a person. */
export async function deleteMyAccount(userId: string, onStep?: (text: string) => void): Promise<void> {
  const ask = async (check: boolean) => {
    const { error } = await supabase.rpc("delete_my_account" as never, { _check: check } as never);
    if (!error) return;
    if (error.code === "P0001") throw new Error(error.message); // ours: an admin, or a plan still running
    throw new Error("Your account could not be deleted. Please try again, or write to us and we will do it.");
  };
  onStep?.("Checking…");
  await ask(true);
  onStep?.("Deleting your files…");
  for (const bucket of BUCKETS) {
    try {
      const files = await filesUnder(bucket, userId);
      for (let i = 0; i < files.length; i += 500) {
        const { error } = await supabase.storage.from(bucket).remove(files.slice(i, i + 500));
        if (error) throw error;
      }
    } catch (e) {
      if (/bucket not found/i.test((e as Error)?.message ?? "")) continue;
      throw new Error("Some files could not be deleted, so your account is still here. Please try again.");
    }
  }
  onStep?.("Deleting your account…");
  await ask(false);
  chatCopy.forgetAll();
  await supabase.auth.signOut({ scope: "local" });
  // What this device kept for them: drafts, books saved for offline, settings.
  try { localStorage.clear(); sessionStorage.clear(); } catch { /* private mode */ }
  try { for (const db of (await indexedDB.databases?.()) ?? []) if (db.name) indexedDB.deleteDatabase(db.name); } catch { /* not supported */ }
}
