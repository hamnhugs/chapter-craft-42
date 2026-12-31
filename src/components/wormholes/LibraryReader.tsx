import { useEffect } from "react";
import { useApp } from "@/context/AppContext";
import { useAuth } from "@/hooks/useAuth";
import { syncLibrary } from "@/lib/wormholes/engine";

/** Keeps the worm's memory in step with the library (lib/wormholes/engine).
 *  Does nothing until it has been asked to read; draws nothing. */
export default function LibraryReader(): null {
  const { user } = useAuth();
  const { books, booksLoading, activeBookId } = useApp();
  const uid = user?.id;
  useEffect(() => {
    // An empty list may only mean "not loaded": never read as "all gone".
    if (!uid || booksLoading || books.length === 0) return;
    const t = window.setTimeout(() => syncLibrary(uid, books, activeBookId), 2500);
    return () => window.clearTimeout(t);
  }, [uid, books, booksLoading, activeBookId]);
  return null;
}
