// Is what this screen shows still in the account?
//
// Chat can be cleared from another tab or another device. Supabase tells
// listeners about a delete with the row's id alone, so a listener filtered to
// one user never hears it; and a phone that was asleep misses live events
// altogether. So a clear is announced, the announcement (and coming back to
// the app) only prompts a question, and the account's answer decides.

/** Asked about at once: the newest, which is where a clear always shows. */
export const CHECK_LIMIT = 100;

type Msg = { id?: string; displayOnly?: boolean };

const baseId = (id: string) => id.replace(/-artifact-\d+$/, "");

/** The newest messages known to have reached the account, oldest first. */
export function idsToCheck(messages: Msg[], saved: ReadonlySet<string>): string[] {
  return messages.flatMap((m) => (m.id && saved.has(m.id) ? [m.id] : [])).slice(-CHECK_LIMIT);
}

/** Drop what the account no longer has. `cleared` when the oldest one asked
 *  about is gone: then so is everything before it. Messages that were never
 *  saved (on their way, or an error card) are not judged by their absence. */
export function dropMissing<T extends Msg>(messages: T[], asked: string[], present: ReadonlySet<string>): { messages: T[]; cleared: boolean } {
  const missing = new Set(asked.filter((id) => !present.has(id)));
  if (missing.size === 0) return { messages, cleared: false };
  const cleared = missing.has(asked[0]);
  // A clear takes everything up to the last message it removed.
  let last = -1;
  if (cleared) messages.forEach((m, i) => { if (m.id && missing.has(m.id)) last = i; });
  return {
    cleared,
    messages: messages.filter((m, i) => {
      const id = m.id ? baseId(m.id) : "";
      if (missing.has(id)) return false;
      return i > last || present.has(id);
    }),
  };
}

/** History under what is already on screen: messages sent while it was loading
 *  stay, and nothing appears twice. */
export function underneath<T extends Msg>(history: T[], current: T[]): T[] {
  const have = new Set(current.map((m) => m.id));
  return [...history.filter((m) => !m.id || !have.has(m.id)), ...current];
}
