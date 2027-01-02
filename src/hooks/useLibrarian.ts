import { useCallback, useEffect, useMemo, useRef, useSyncExternalStore } from "react";
import { toast } from "sonner";
import { useApp } from "@/context/AppContext";
import { useAuth } from "@/hooks/useAuth";
import { useChatSettings } from "@/hooks/useChatSettings";
import { modelFor, useBackgroundOn } from "@/lib/background/house";
import { useCatalogJobs } from "@/lib/catalogJobs";
import { cannot, librarian, WORTH_SORTING, type Hands, type Outcome } from "@/lib/librarian/librarian";
import { memory } from "@/lib/librarian/memory";
import { modelProvider } from "@/lib/providers/registry";
import { useStructureJobs } from "@/lib/structureJobs";

/** The librarian as the screen sees it. */
export function useLibrarian() {
  const { getBooks, getShelves, refreshShelves, loadFocus, shelves, shelvesReady } = useApp();
  const { user } = useAuth();
  const { selectedModel, utilityModel, apiKey, geminiApiKey, vercelApiKey, nvidiaKeyLast4, loaded } = useChatSettings();
  const uid = user?.id ?? null;
  const work = useSyncExternalStore(librarian.subscribe, librarian.get);
  const mind = useSyncExternalStore(memory.subscribe, memory.get);
  const house = useBackgroundOn();
  const settings = useMemo(() => ({
    model: house ? modelFor("librarian", selectedModel) : selectedModel, placeModel: house ? undefined : utilityModel || undefined,
    keys: { apiKey: apiKey || undefined, geminiApiKey: geminiApiKey || undefined, vercelApiKey: vercelApiKey || undefined, nvidiaKeyLast4: nvidiaKeyLast4 || undefined },
  }), [house, selectedModel, utilityModel, apiKey, geminiApiKey, vercelApiKey, nvidiaKeyLast4]);
  const hands = useRef<Hands | null>(null);
  hands.current = uid && shelvesReady && refreshShelves ? {
    uid, settings, getBooks, getShelves, refreshShelves,
    loadBooks: (ids) => loadFocus(ids.length ? { kind: "books", bookIds: ids, neurons: { kind: "keep" } } : { kind: "none", neurons: { kind: "keep" } }, { toast: false, navigate: false }),
  } : null;
  const go = useCallback(async (run: (h: Hands) => Promise<Outcome>): Promise<Outcome> => (
    hands.current ? run(hands.current) : { ok: false, said: "Your library is still loading. Try again in a moment." }
  ), []);
  const tidy = useCallback(() => { librarian.forgetFailures(); return go(librarian.tidy); }, [go]);
  const tidyFirst = useCallback(() => go(librarian.tidyFirst), [go]);
  const file = useCallback(() => go(librarian.file), [go]);
  const undo = useCallback((change?: Outcome["change"]) => go((h) => librarian.undo(h, change)), [go]);
  return {
    work, mind, tidy, tidyFirst, file, undo,
    /** Everything it needs has been read. */
    ready: !!hands.current && loaded !== false,
    /** Why it cannot work, or null. */
    missing: cannot(settings),
    /** The free first questions are for the reader, not for housekeeping
     *  (which has free models of its own when the house runs it). */
    free: !house && modelProvider(selectedModel || "") === "starter",
    started: librarian.started(shelves),
  };
}

/**
 * The librarian's own initiative. Mounted once, outside every tab: books also
 * arrive while you read or talk.
 */
export function useLibrarianKeeper() {
  const { books, shelves, activeTab, refreshShelves, shelvesReady } = useApp();
  const { user } = useAuth();
  const { work, mind, tidyFirst, file, undo, ready, missing, free, started } = useLibrarian();
  const structure = useStructureJobs(), catalog = useCatalogJobs();
  const uid = user?.id ?? null;
  const tab = useRef(activeTab);
  tab.current = activeTab;

  useEffect(() => { memory.init(uid); return () => librarian.stop(); }, [uid]);

  // Another device may have moved shelves since this one last looked.
  useEffect(() => {
    if (!shelvesReady || !refreshShelves) return;
    let last = Date.now();
    const look = () => {
      if (document.visibilityState !== "visible" || Date.now() - last < 5 * 60_000 || librarian.busy) return;
      last = Date.now();
      void memory.sync();
      void refreshShelves();
    };
    document.addEventListener("visibilitychange", look);
    return () => document.removeEventListener("visibilitychange", look);
  }, [shelvesReady, refreshShelves]);

  const waiting = mind.on ? librarian.waiting(books) : [];
  // A new book is worth more once its chapters or summary are in, but it does
  // not wait for them for ever.
  const unsettled = waiting.some((b) => [structure[b.id], catalog[b.id]].some((j) => j && (j.status === "queued" || j.status === "running")) && Date.now() - b.addedAt < 4 * 60_000);
  const key = waiting.map((b) => b.id).join();
  const may = ready && mind.on && !missing && !free && work.at === "rest" && !unsettled && !librarian.handsOff(shelves);
  const first = !started;
  const due = may && (first ? activeTab === "library" && books.length >= WORTH_SORTING && librarian.mayBegin : waiting.length > 0);
  const runs = useRef({ file, tidyFirst, undo });
  runs.current = { file, tidyFirst, undo };
  useEffect(() => {
    if (!due) return;
    const t = window.setTimeout(async () => {
      if (!uid || !(await memory.known(uid)) || !memory.get().on || librarian.busy || librarian.resting || document.visibilityState === "hidden") return;
      if (first) { if (!memory.get().started) await runs.current.tidyFirst(); return; }
      const out = await runs.current.file();
      // Seen in the Library, where it happened. Elsewhere it is only written down.
      if (out.ok && out.change && tab.current === "library") {
        const change = out.change;
        toast(out.said, { action: { label: "Undo", onClick: () => { void runs.current.undo(change); } } });
      }
    }, 5_000);
    return () => window.clearTimeout(t);
  }, [due, first, key, uid]);
}
