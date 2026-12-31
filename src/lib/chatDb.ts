// Chat's reads and writes against the account. See chatOutbox / chatReconcile.
import { supabase } from "@/integrations/supabase/client";
import type { ChatDb, DbError } from "@/lib/chatOutbox";
import { isMissingColumn } from "@/lib/chatOutbox";

const TIMEOUT_MS = 20_000;
const table = () => supabase.from("chat_messages") as any;
const limit = () => AbortSignal.timeout(TIMEOUT_MS);

async function write(q: PromiseLike<{ error: any; status?: number }>): Promise<DbError | null> {
  try {
    const { error, status } = await q;
    return error ? { code: error.code, message: error.message, status } : null;
  } catch (e: any) { return { message: e?.message }; }
}

async function sessionUser(): Promise<string | null> {
  try {
    const got = await Promise.race([
      supabase.auth.getSession(),
      new Promise<null>((r) => setTimeout(() => r(null), TIMEOUT_MS)),
    ]);
    return got?.data.session?.user?.id ?? null;
  } catch { return null; }
}

export const chatDb: ChatDb = {
  insert: (row) => write(table().insert(row).abortSignal(limit())),
  clear: (uid) => write(table().delete().eq("user_id", uid).abortSignal(limit())),
  remove: (id) => write(table().delete().eq("id", id).abortSignal(limit())),
  sessionUser,
};

/** Rows, or null when the answer can't be trusted. With no sign-in the client
 *  asks as nobody and gets an empty list and no error, which looks exactly
 *  like an empty chat. */
async function trusted(uid: string, ask: () => PromiseLike<{ data: any; error: any }>): Promise<{ rows: any[] | null; error?: any }> {
  try {
    if ((await sessionUser()) !== uid) return { rows: null };
    const { data, error } = await ask();
    if (error) return { rows: null, error };
    if ((await sessionUser()) !== uid) return { rows: null };
    return { rows: data ?? [] };
  } catch (error) { return { rows: null, error }; }
}

const COLUMNS = [
  "id, role, content, created_at, images, videos, splats, artifacts, tool_events",
  "id, role, content, created_at, images, videos, splats",
  "id, role, content, created_at, images, videos",
  "id, role, content, created_at, images",
  "id, role, content, created_at",
];

/** Newest `size` messages, newest first; null when it could not be read. */
export async function readNewest(uid: string, size: number): Promise<any[] | null> {
  for (const cols of COLUMNS) {
    const { rows, error } = await trusted(uid, () => table().select(cols).eq("user_id", uid)
      .order("created_at", { ascending: false }).order("id", { ascending: false }).limit(size).abortSignal(limit()));
    if (rows) return rows;
    if (!isMissingColumn(error)) {
      if (error) console.error("Failed to load chat history:", error);
      return null;
    }
  }
  return null;
}

/** Which of these the account still has; null when it could not say. */
export async function stillThere(uid: string, ids: string[]): Promise<Set<string> | null> {
  if (!ids.length) return new Set();
  const { rows } = await trusted(uid, () => table().select("id").eq("user_id", uid).in("id", ids).abortSignal(limit()));
  return rows && new Set(rows.map((r) => r.id));
}
