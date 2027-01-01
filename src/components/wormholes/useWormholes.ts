import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { useChatSettings } from "@/hooks/useChatSettings";
import { resolveUtilityModel } from "@/lib/chatHistory";
import { nvidiaNoThinkingBody } from "@/lib/nvidiaCatalog";
import { providerConfigured, providerKey, resolveModel } from "@/lib/providers/registry";
import type { BookDocument } from "@/types/library";
import { dig, MIN_PAGE_WORDS, type Complete } from "@/lib/wormholes/dig";
import { libraryOwner, libraryReading, searchByMeaning, warmUp } from "@/lib/wormholes/engine";
import {
  drop, DWELL_MS, keep, libraryStamp, loadManners, looked, mayLook, mayNudge, nudged, pageRead, recall, saveManners, waved, welcomed,
  type Manners,
} from "@/lib/wormholes/manners";
import { countWords } from "@/lib/wormholes/passages";
import type { Wormhole } from "@/lib/wormholes/types";

export type Looking = "waiting" | "looking" | "done" | "short" | "no-model" | "failed";

/** For the lab and tests: stands in for the reader's model. */
let standIn: Complete | null = null;
export function setWormholeModel(c: Complete | null): void { standIn = c; }

/**
 * One page at a time: wait until it is being read, look once, remember what
 * was found. Turning the page drops whatever was still under way.
 */
export function useWormholes(opts: {
  book: BookDocument;
  books: readonly BookDocument[];
  page: number;
  /** Null until the document is loaded. */
  pageText: ((page: number) => Promise<string>) | null;
  enabled: boolean;
}) {
  const { book, books, page, pageText, enabled } = opts;
  const reading = useSyncExternalStore(libraryReading.subscribe, libraryReading.get);
  const settings = useChatSettings();
  const settingsRef = useRef(settings);
  settingsRef.current = settings;

  const [links, setLinks] = useState<Wormhole[]>([]);
  const [looking, setLooking] = useState<Looking>("waiting");
  const [nudge, setNudge] = useState<Wormhole | null>(null);
  const manners = useRef<Manners>(loadManners());
  const change = (f: (m: Manners) => Manners) => { manners.current = f(manners.current); saveManners(manners.current); };

  const booksRef = useRef(books);
  booksRef.current = books;
  const stamp = useMemo(() => libraryStamp(books.map((b) => b.id)), [books]);

  const complete = useCallback<Complete>(async (system, user, maxTokens, signal) => {
    if (standIn) return standIn(system, user, maxTokens, signal);
    const s = settingsRef.current;
    const keys = { apiKey: s.apiKey, geminiApiKey: s.geminiApiKey, vercelApiKey: s.vercelApiKey, nvidiaKeyLast4: s.nvidiaKeyLast4 };
    const { adapter, provider, localId } = resolveModel(resolveUtilityModel(s.utilityModel, s.selectedModel));
    return adapter.completeChat({
      model: localId,
      // Room for a model that thinks first.
      maxTokens: maxTokens + 1500,
      apiKey: providerKey(provider, keys),
      extraBody: provider === "nvidia" ? nvidiaNoThinkingBody(localId) : undefined,
      signal,
      messages: [{ role: "system", content: system }, { role: "user", content: user }],
    });
  }, []);
  const hasModel = useCallback(() => {
    if (standIn) return true;
    const s = settingsRef.current;
    const model = resolveUtilityModel(s.utilityModel, s.selectedModel);
    return !!model && providerConfigured(resolveModel(model).provider, { apiKey: s.apiKey, geminiApiKey: s.geminiApiKey, vercelApiKey: s.vercelApiKey, nvidiaKeyLast4: s.nvidiaKeyLast4 });
  }, []);

  const running = useRef<AbortController | null>(null);
  const look = useCallback(async (asked: boolean) => {
    if (!pageText || running.current) return;
    if (!hasModel()) { setLooking("no-model"); return; }
    const ctl = new AbortController();
    running.current = ctl;
    setLooking("looking");
    try {
      // Lines on the page are not sentences: join them.
      const text = (await pageText(page)).replace(/\s+/g, " ").trim();
      if (ctl.signal.aborted) return;
      if (countWords(text) < MIN_PAGE_WORDS) { setLooking("short"); return; }
      change(looked);
      warmUp();
      const found = (await dig(
        { bookId: book.id, bookTitle: book.title, page, text },
        {
          complete,
          search: (s, o) => searchByMeaning(s, { exceptBook: o.exceptBook, limit: o.perSentence, perBook: 2 }),
          signal: ctl.signal,
        },
      )).filter((l) => booksRef.current.some((b) => b.id === l.there.bookId));
      if (ctl.signal.aborted) return;
      keep(libraryOwner(), book.id, page, stamp, found);
      setLinks(found);
      setLooking("done");
      if (found.length && !asked && mayNudge(manners.current)) {
        change(nudged);
        setNudge(found[0]);
      }
    } catch (e) {
      if (ctl.signal.aborted) return;
      console.warn("Wormholes: this page could not be checked:", e);
      setLooking("failed");
    } finally {
      if (running.current === ctl) running.current = null;
    }
  }, [book.id, book.title, page, pageText, complete, hasModel, stamp]);
  const lookRef = useRef(look);
  lookRef.current = look;

  const ready = reading.state === "ready" && reading.books > 1;
  const canRead = !!pageText;
  useEffect(() => {
    setLinks([]);
    setNudge(null);
    setLooking("waiting");
    if (!enabled || !ready || !canRead) return;
    const before = recall(libraryOwner(), book.id, page, stamp, (id) => booksRef.current.some((b) => b.id === id));
    if (before) { setLinks(before); setLooking("done"); }
    const t = window.setTimeout(() => {
      if (document.visibilityState !== "visible") return;
      change(pageRead);
      if (!before && mayLook(manners.current)) void lookRef.current(false);
    }, DWELL_MS);
    return () => {
      window.clearTimeout(t);
      running.current?.abort();
      running.current = null;
    };
  }, [enabled, ready, canRead, book.id, page, stamp]);

  return {
    reading, links, looking, nudge,
    lookNow: () => void look(true),
    /** The card was opened. */
    opened: () => { if (nudge) change(welcomed); setNudge(null); },
    /** The nudge went unanswered: it folds away, the find stays. */
    settle: () => setNudge(null),
    dismiss: (l: Wormhole) => {
      change(waved);
      drop(libraryOwner(), l);
      setLinks((all) => all.filter((x) => x.id !== l.id));
      setNudge(null);
    },
  };
}
