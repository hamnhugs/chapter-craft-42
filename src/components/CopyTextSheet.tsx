import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "@/components/ui/sheet";
import { copyText, markdownToPlain } from "@/lib/plainText";

/**
 * One chat bubble's text, on its own, to copy from.
 *
 * WHY A PANEL. Selecting inside the transcript on Android does not stay inside
 * the bubble: the handles run on into the next message and "Select all" takes
 * the whole page, because to the browser the transcript is one document. No
 * CSS fences a selection into an element (`user-select: contain` never shipped
 * outside old Edge). A form field is the one thing every browser already
 * treats as its own selection scope — handles stop at its edges and "Select
 * all" means all of the field — so the text goes in a read-only textarea,
 * which also keeps the soft keyboard down.
 *
 * Two buttons do the copying, so nothing depends on Android's floating
 * selection menu, which sometimes turns up without "Copy" on it.
 */
const CopyTextSheet: React.FC<{
  /** The message as stored (markdown), or null when closed. */
  text: string | null;
  onClose: () => void;
}> = ({ text, onClose }) => {
  const plain = useMemo(() => (text ? markdownToPlain(text) : ""), [text]);
  const area = useRef<HTMLTextAreaElement>(null);
  const [picked, setPicked] = useState("");
  // A bottom sheet where the screen is narrow (full width for the text, under
  // the thumb); a side panel where there is room for one.
  const side = useMemo(
    () => (typeof window !== "undefined" && window.matchMedia("(min-width: 640px)").matches ? "right" : "bottom"),
    // Re-read each time it opens: the phone may have been turned since.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [text],
  );

  const readPicked = useCallback(() => {
    const el = area.current;
    if (!el) return;
    setPicked(el.value.slice(el.selectionStart ?? 0, el.selectionEnd ?? 0));
  }, []);

  useEffect(() => {
    setPicked("");
    if (text === null) return;
    // Dragging a selection handle reports here on Android; `select` on the
    // field alone misses some of those moves.
    document.addEventListener("selectionchange", readPicked);
    return () => document.removeEventListener("selectionchange", readPicked);
  }, [text, readPicked]);

  const copy = async (what: string, done: string, close: boolean) => {
    const ok = await copyText(what);
    if (ok) toast.success(done);
    else toast.error("Couldn't copy — press and hold the text and use Copy.");
    if (ok && close) onClose();
  };

  return (
    <Sheet open={text !== null} onOpenChange={(o) => { if (!o) onClose(); }}>
      <SheetContent
        side={side}
        // Nothing takes focus on open: a focused field scrolls and shows a caret.
        onOpenAutoFocus={(e) => e.preventDefault()}
        data-copy-sheet
        className={`flex flex-col gap-3 bg-surface-container-low border-outline-variant/20 p-4 ${
          side === "bottom"
            ? "h-[80dvh] max-h-[80dvh] rounded-t-2xl pb-[calc(env(safe-area-inset-bottom)+1rem)]"
            : "w-[min(28rem,90vw)] sm:max-w-md"
        }`}
      >
        <div className="pr-8">
          <SheetTitle className="font-headline text-lg text-foreground">Copy text</SheetTitle>
          <SheetDescription className="text-xs text-on-surface-variant">
            Copy all of it, or press and hold a word and drag the handles to pick a part.
          </SheetDescription>
        </div>
        <textarea
          ref={area}
          readOnly
          value={plain}
          onSelect={readPicked}
          onTouchEnd={() => window.setTimeout(readPicked, 0)}
          aria-label="Message text"
          // 16px: below that, iOS zooms the page when the field is touched.
          className="flex-1 min-h-0 w-full resize-none rounded-xl border border-outline-variant/25 bg-surface-container-high p-3 text-base leading-relaxed text-foreground select-text overscroll-contain focus:outline-none focus:border-primary/50"
        />
        <div className="flex gap-2">
          <button type="button" className="cc-btn3d flex-1 min-w-0 whitespace-nowrap max-sm:!px-2 max-sm:!text-[0.95rem]" data-size="lg" onClick={() => copy(plain, "Copied", true)}>
            <span className="material-symbols-outlined" aria-hidden>content_copy</span>
            Copy all
          </button>
          <button
            type="button"
            className="cc-btn3d flex-1 min-w-0 whitespace-nowrap max-sm:!px-2 max-sm:!text-[0.95rem]"
            data-tone="accent"
            data-size="lg"
            disabled={!picked.trim()}
            onClick={() => copy(picked, "Copied the selected part", false)}
          >
            <span className="material-symbols-outlined" aria-hidden>select_all</span>
            Copy selected
          </button>
        </div>
      </SheetContent>
    </Sheet>
  );
};

export default CopyTextSheet;
