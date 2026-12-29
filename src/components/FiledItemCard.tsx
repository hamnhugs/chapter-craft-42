/**
 * A Workspace file Chat really stored, under the reply that made it. One tap
 * opens it. No card means nothing was saved. docs/chat-fixes/truth.md
 */
import type { FiledItemEvent } from "@/lib/workspaceSave";

export function FiledItemCard({ file, onOpen }: { file: FiledItemEvent; onOpen: (itemId: string) => void }) {
  const headline = file.created ? "Saved to your Workspace" : "Already in your Workspace";
  const where = file.notebookName ?? "Needs a notebook";
  return (
    <button
      type="button"
      onClick={() => onOpen(file.itemId)}
      aria-label={`${headline}: ${file.title}. Open the file.`}
      data-testid="filed-item-card"
      className="mt-2 w-full max-w-[26rem] min-w-0 text-left rounded-2xl border border-primary/30 bg-surface-container-high px-4 py-3 shadow-md transition-colors hover:border-primary/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
    >
      <span className="flex items-center gap-2">
        <span className="material-symbols-outlined shrink-0 text-xl text-primary" aria-hidden>description</span>
        <span className="min-w-0 flex-1 truncate text-[12px] font-bold uppercase tracking-wider text-primary">{headline}</span>
        <span className="material-symbols-outlined shrink-0 text-xl text-on-surface-variant" aria-hidden>chevron_right</span>
      </span>
      <span className="mt-2 block font-headline text-[17px] font-bold leading-snug text-foreground line-clamp-2 break-words">{file.title}</span>
      <span className="mt-1 block truncate text-[13px] text-on-surface-variant">
        {where}{file.deviceOnly ? " · on this device only for now" : ""}
      </span>
    </button>
  );
}
