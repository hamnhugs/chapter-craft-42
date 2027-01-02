import { useEffect, useRef } from "react";
import { useApp } from "@/context/AppContext";
import { useAuth } from "@/hooks/useAuth";
import { useChatSettings } from "@/hooks/useChatSettings";
import { again, againFor } from "@/lib/background/again";
import { backgroundOn, checkBackground } from "@/lib/background/house";
import { autoTagBooks } from "@/lib/autoTag";
import { catalogJobs } from "@/lib/catalogJobs";
import { arePlainChapters } from "@/lib/plainChapters";
import { structureJobs } from "@/lib/structureJobs";

/**
 * Background jobs that found no free model, run again when their time comes,
 * whichever tab is open. Mounted once. Each job notes itself when it has to
 * wait (lib/background/again.ts) and is crossed off when it is done.
 */
export function useBackgroundKeeper() {
  const { user } = useAuth();
  const app = useApp();
  const s = useChatSettings();
  const now = useRef({ app, s });
  now.current = { app, s };
  const uid = user?.id ?? null;

  useEffect(() => { againFor(uid); void checkBackground(uid); }, [uid]);

  useEffect(() => {
    if (!uid) return;
    let busy = false;
    const look = async () => {
      if (busy || document.visibilityState !== "visible" || !backgroundOn()) return;
      busy = true;
      try { for (const x of again.due()) await once(x.job, x.bookId); } finally { busy = false; }
    };
    const once = async (job: "chapters" | "catalog" | "tags", bookId: string) => {
      const { app, s } = now.current;
      const find = () => now.current.app.getBooks().find((b) => b.id === bookId);
      const book = find();
      if (!book) { if (app.getBooks().length) again.done(job, bookId); return; }
      const keys = { apiKey: s.apiKey || undefined, geminiApiKey: s.geminiApiKey || undefined, vercelApiKey: s.vercelApiKey || undefined, nvidiaKeyLast4: s.nvidiaKeyLast4 || undefined };
      const catalog = () => catalogJobs.enqueue({
        bookId, getBook: find, settings: { model: s.selectedModel, keys }, onGists: app.applyChapterGists, onSummary: app.applyBookSummary,
      });
      if (job === "catalog") { catalog(); return; }
      if (job === "chapters") {
        // Chapters made meanwhile, by hand or on another device, stay. The
        // plain blocks a first book starts with are what this replaces.
        const plain = arePlainChapters(book.chapters);
        if (book.chapters.length && !plain) { again.done(job, bookId); return; }
        structureJobs.enqueue({
          bookId,
          load: async () => {
            const fileUrl = await now.current.app.loadBookFile(bookId);
            if (!fileUrl) throw new Error("Could not load this book's file from storage.");
            return { fileUrl };
          },
          apiKey: keys.apiKey,
          replaceChapters: plain && book.chapters.length ? book.chapters : undefined,
          deps: { addChapter: app.addChapter, removeChapter: app.removeChapter },
          onComplete: catalog,
        });
        return;
      }
      if (book.category) { again.done(job, bookId); return; }
      try {
        const got = await autoTagBooks([book], app.getBooks(), { apiKey: keys.apiKey });
        for (const r of got) await app.updateBookTags(r.id, r.category, r.tags);
        again.done(job, bookId);
      } catch { again.note(job, bookId); }
    };
    const every = window.setInterval(() => void look(), 60_000);
    const first = window.setTimeout(() => void look(), 20_000);
    document.addEventListener("visibilitychange", look);
    return () => { clearInterval(every); clearTimeout(first); document.removeEventListener("visibilitychange", look); };
  }, [uid]);
}
