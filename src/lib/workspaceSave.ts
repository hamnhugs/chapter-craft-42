/**
 * Saying what really happened to a Workspace file (docs/chat-fixes/truth.md).
 *
 * The store is optimistic: it shows a file at once and sends it in the
 * background. Chat used to be told "ok" at that first step, so a file the
 * account refused was still reported as saved. Here the save is waited for,
 * and the model, the card and the spoken reply all get the same answer.
 */
import type { Artifact } from "@/lib/artifacts";
import type { ToolEvent } from "@/lib/chatTools";
import { workspaceStore, type SaveOutcome, type WorkspaceItem } from "@/lib/workspaceStore";

/** A file this call put in the Workspace, drawn as a card that opens it. */
export interface FiledItemEvent {
  itemId: string;
  title: string;
  /** Drawn documents already have their own bubble; other files need the card. */
  itemKind: string;
  /** false: the same file was already there, and nothing was added. */
  created: boolean;
  /** true: on this device only, still to reach the account. */
  deviceOnly?: boolean;
  /** Where the Workspace lists it. null = "Needs a notebook". */
  notebookName: string | null;
}

export interface SaveReport {
  ok: boolean;
  /** Fields for the model. */
  result: Record<string, unknown>;
  summary: string;
  filed?: FiledItemEvent;
}

export function reportSave(
  item: WorkspaceItem,
  created: boolean,
  outcome: SaveOutcome,
  notebookName: string | null,
): SaveReport {
  if (outcome === "memory") {
    return {
      ok: false,
      result: {
        ok: false,
        item_id: item.id,
        error: "NOT saved: neither the account nor this device could store the file. It is on screen until the page reloads. Tell the user it was not saved and to copy or download it now.",
        retriable: false,
      },
      summary: `"${item.title}" could not be stored. Copy or download it before reloading`,
    };
  }
  const place = notebookName ? `under the notebook "${notebookName}"` : `under "Needs a notebook"`;
  const deviceOnly = outcome === "device";
  return {
    ok: true,
    result: {
      ok: true,
      item_id: item.id,
      kind: item.kind,
      title: item.title,
      chars: item.content.length,
      already_saved: !created,
      filed_under: notebookName ?? "Needs a notebook",
      note:
        (created
          ? `Saved to the user's Workspace, ${place}. A card under your reply opens it. Don't also paste the whole file into your reply; say it's saved and describe what's in it.`
          : `An identical file was already in the Workspace, ${place}; nothing was duplicated.`) +
        (deviceOnly ? " It is on this device only for now and reaches the account at the next sync; say so in a few words." : ""),
    },
    summary: created ? `Saved "${item.title}"` : `Already saved: "${item.title}"`,
    filed: { itemId: item.id, title: item.title, itemKind: item.kind, created, notebookName, ...(deviceOnly ? { deviceOnly } : {}) },
  };
}

/**
 * File a drawn document the moment its tool has run. This used to wait for
 * the end of the reply, so stopping the reply, or a connection that dropped
 * in a later step, lost a document the model had been told was created.
 */
export async function fileArtifact(
  art: Artifact,
  userId: string | null,
  notebookName: (id: string) => string | null,
): Promise<SaveReport & { itemId: string }> {
  const kind = art.kind === "svg" ? "svg" : "html";
  const existing = workspaceStore.getAll().find((i) =>
    i.kind === kind && i.title === art.title && i.content === art.content && (i.userId == null || i.userId === userId));
  const item = existing ?? workspaceStore.add({ userId, kind, title: art.title, content: art.content, meta: { source: "Artifact" } });
  const outcome = await workspaceStore.whenSaved(item.id);
  const wikiId = item.meta?.wikiId;
  return { ...reportSave(item, !existing, outcome, wikiId ? notebookName(wikiId) : null), itemId: item.id };
}

/** Put a save's real outcome on the tool's event and result. */
export function applySaveReport(event: ToolEvent, result: unknown, saved: SaveReport): unknown {
  if (saved.filed) event.filed = saved.filed;
  if (!saved.ok) {
    event.ok = false;
    event.summary = saved.summary;
  }
  const base = result && typeof result === "object" && !Array.isArray(result) ? (result as Record<string, unknown>) : {};
  // A tool's own refusal ("not attached to the master") outranks the filing.
  if ("error" in base) return { ...base, workspace: saved.result };
  return saved.ok ? { ...base, workspace: saved.result } : { ...base, ...saved.result };
}
