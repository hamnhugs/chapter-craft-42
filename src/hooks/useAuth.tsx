import { useState, useEffect, useRef } from "react";
import { supabase } from "@/integrations/supabase/client";
import { chatCopy } from "@/lib/chatKeep";
import type { User } from "@supabase/supabase-js";

/**
 * The Supabase client announces the signed-in user several times in a row —
 * SIGNED_IN, INITIAL_SESSION and the getSession() answer at startup — and
 * each time hands over a freshly parsed copy: a new object with the same
 * contents. Everything keyed on `user` (the library read, chapters, shelves,
 * notebooks, the live-updates channel) saw a "new" user each time, threw away
 * the request it had just sent and started again: up to three library loads
 * for one page open.
 *
 * A copy that says exactly what the last one said, arriving within a few
 * seconds of it, is the same announcement repeated, and keeps the object
 * already in hand. Anything that differs, or arrives later (coming back to
 * the tab, a token refresh), passes through as before.
 */
const REPEAT_WINDOW_MS = 5000;

export const useAuth = () => {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);
  const lastHeard = useRef<{ json: string; at: number } | null>(null);

  useEffect(() => {
    const hear = (next: User | null) => {
      const now = Date.now();
      const json = next ? JSON.stringify(next) : "";
      const prev = lastHeard.current;
      const repeat = !!next && !!prev && prev.json === json && now - prev.at < REPEAT_WINDOW_MS;
      lastHeard.current = { json, at: repeat ? prev!.at : now };
      setUser((current) => (repeat && current ? current : next));
      setLoading(false);
    };

    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, session) => {
      hear(session?.user ?? null);
    });

    supabase.auth.getSession().then(({ data: { session } }) => {
      hear(session?.user ?? null);
    });

    return () => subscription.unsubscribe();
  }, []);

  // "local" ends the session on this device only — other devices stay signed
  // in — and clears it here even when the server can't be reached.
  const signOut = () => { chatCopy.forgetAll(); return supabase.auth.signOut({ scope: "local" }); };

  return { user, loading, signOut };
};
