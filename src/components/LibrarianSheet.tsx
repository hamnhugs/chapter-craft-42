import React from "react";
import { toast } from "sonner";
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "@/components/ui/sheet";
import { Switch } from "@/components/ui/switch";
import { useApp } from "@/context/AppContext";
import { useLibrarian } from "@/hooks/useLibrarian";
import { librarian, type Work } from "@/lib/librarian/librarian";
import { memory } from "@/lib/librarian/memory";
import { openModelPicker } from "@/lib/modelPickerNav";

export function workLabel(w: Work): string {
  if (w.at === "rest") return "";
  if (w.job === "undo") return "Putting everything back…";
  if (w.at === "looking") return "Looking over your books…";
  if (w.at === "planning") return "Deciding on the shelves…";
  if (w.at === "placing") return w.total > 1 ? `Sorting books, ${w.done} of ${w.total}…` : "Finding its shelf…";
  return "Putting books on their shelves…";
}

const day = (iso: string) => new Date(iso).toLocaleDateString(undefined, { day: "numeric", month: "short" });

const HIDE = "cc_librarian_hidden";
const dismissed = (at: string) => { try { return localStorage.getItem(HIDE) === at; } catch { return false; } };
const dismiss = (at: string) => { try { localStorage.setItem(HIDE, at); } catch { /* until the next visit */ } };

/** One line in the Library: what the librarian is doing, or just did. */
export const LibrarianLine: React.FC<{ onOpen: () => void }> = ({ onOpen }) => {
  const { work, mind, undo } = useLibrarian();
  if (work.at !== "rest") {
    return (
      <div className="cc-librarian-line" role="status" data-busy>
        <span className="material-symbols-outlined" aria-hidden>shelves</span>
        <span className="min-w-0 flex-1 truncate">{workLabel(work)}</span>
        {work.job !== "undo" && work.at !== "moving" && <button type="button" onClick={librarian.stop}>Stop</button>}
        <span className="cc-librarian-bar" aria-hidden><span style={{ transform: `scaleX(${work.total ? work.done / work.total : 0})` }} /></span>
      </div>
    );
  }
  // The news stays until it is read, not until a timer runs out.
  if (mind.last && mind.undo && !dismissed(mind.last.at)) {
    return (
      <div className="cc-librarian-line" role="status">
        <span className="material-symbols-outlined" aria-hidden>check_circle</span>
        <button type="button" className="min-w-0 flex-1 py-2 text-left leading-snug" onClick={onOpen}>
          {mind.last.before > mind.last.shelves ? `${mind.last.before} shelves are now ${mind.last.shelves}` : `Sorted onto ${mind.last.shelves} shelves`}
        </button>
        <button type="button" onClick={() => { void undo().then((o) => (o.ok ? toast.success(o.said) : toast.error(o.said))); }}>Put back</button>
        <button type="button" aria-label="Hide this" onClick={() => { dismiss(mind.last!.at); memory.change({}); }}>
          <span className="material-symbols-outlined" aria-hidden>close</span>
        </button>
      </div>
    );
  }
  return null;
};
/** Everything about the librarian: its switch, its work, and the way back. */
const LibrarianSheet: React.FC<{ open: boolean; onOpenChange: (o: boolean) => void }> = ({ open, onOpenChange }) => {
  const { work, mind, tidy, undo, missing, started, ready } = useLibrarian();
  const { books } = useApp();
  const busy = work.at !== "rest";
  const say = (o: { ok: boolean; said: string }) => { if (o.ok) toast.success(o.said); else toast.error(o.said); };
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="bottom" className="cc-shelf-sheet max-h-[85dvh]" onOpenAutoFocus={(e) => e.preventDefault()}>
        <SheetTitle className="font-headline text-lg text-foreground">Librarian</SheetTitle>
        <SheetDescription className="text-sm text-on-surface-variant">
          Sorts your books onto shelves, names the shelves, and files new books. After that, anything you move, make or name yourself is left alone.
        </SheetDescription>
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain -mx-2 px-2 flex flex-col gap-4">
          <label className="flex min-h-12 items-center justify-between gap-4">
            <span className="font-semibold">Keep my library organized</span>
            <Switch checked={mind.on} onCheckedChange={(on) => { memory.change({ on }); if (!on) librarian.stop(); else librarian.forgetFailures(); }} />
          </label>
          {missing ? (
            <div className="flex flex-wrap items-center gap-3">
              <p className="flex-1 min-w-48 text-sm">{missing}</p>
              <button type="button" className="cc-btn3d" onClick={() => { onOpenChange(false); openModelPicker(); }}>Choose a model</button>
            </div>
          ) : (
            <div className="flex flex-wrap gap-2">
              <button type="button" className="cc-btn3d" data-tone="accent" disabled={busy || !ready || books.length < 2} onClick={() => { onOpenChange(false); void tidy().then(say); }}>
                <span className="material-symbols-outlined" aria-hidden>shelves</span> {started ? "Sort everything again" : "Sort my library"}
              </button>
              {mind.undo && (
                <button type="button" className="cc-btn3d" data-tone="quiet" disabled={busy || !ready} onClick={() => { onOpenChange(false); void undo().then(say); }}>
                  <span className="material-symbols-outlined" aria-hidden>undo</span> Put the shelves back
                </button>
              )}
            </div>
          )}
          {busy && <p className="text-sm" role="status">{workLabel(work)}</p>}
          {work.at === "rest" && work.error && <p className="text-sm text-destructive">{work.error}</p>}
          {mind.log.length > 0 && (
            <ul className="flex flex-col" aria-label="What the librarian did">
              {mind.log.map((n, i) => (
                <li key={`${n.at}-${i}`} className="flex gap-4 border-t border-outline-variant/20 py-2.5 text-sm">
                  <span className="min-w-0 flex-1 break-words">{n.text}</span>
                  <time className="shrink-0 text-on-surface-variant" dateTime={n.at}>{day(n.at)}</time>
                </li>
              ))}
            </ul>
          )}
        </div>
      </SheetContent>
    </Sheet>
  );
};

export default LibrarianSheet;
