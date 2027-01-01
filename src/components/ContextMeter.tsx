import React, { useState } from "react";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useContextMeter, meterParts, type MeterView } from "@/lib/contextMeter";
import { spent, useChatStats } from "@/lib/chatStats";
import { resolveSaved, tokens } from "@/lib/modelMarket";
import { cachedLists } from "@/lib/shops";
import LivingBar from "@/components/LivingBar";
import { useTheme } from "@/context/ThemeContext";
import type { WormBridge } from "@/lib/bar/barFx";
import type { BookWormHandle } from "@/components/BookWorm";
import "@/styles/context-meter.css";

const n = (v: number) => v.toLocaleString("en-US");
/** Never "100%" once something has been sent, never "0%" while there is room. */
const percent = (left: number) => (left >= 1 ? 100 : Math.min(99, Math.max(left > 0 ? 1 : 0, Math.round(left * 100))));

function advice(v: MeterView): string {
  if (v.left === null) return "";
  if (v.level === "roomy") return "Plenty of room. Nothing to do.";
  const books = (v.reading?.sizes.books ?? 0) > (v.reading?.tokens ?? 0); // over a quarter of it, in characters
  const how = books ? "Take out a book you are not asking about" : "Close a notebook or unpin a file you are not asking about";
  return v.level === "filling"
    ? `Getting full. ${how}, and answers stay sharp.`
    : `Nearly full. ${how}, or choose a model with a bigger memory.`;
}

/**
 * The bar the worm sits on: how much room the model has left, how many
 * messages you have sent and how long you have been talking. Tap for what is
 * using the room. The numbers come from lib/contextMeter and lib/chatStats.
 */
interface Props {
  model: string;
  /** The worm standing on it, when there is one (lib/bar/barFx.ts). */
  bridge?: WormBridge;
  worm?: React.RefObject<BookWormHandle>;
  calm?: boolean;
}

const ContextMeter: React.FC<Props> = ({ model, bridge, worm, calm }) => {
  const { themeId } = useTheme();
  const v = useContextMeter(model);
  const chat = useChatStats();
  const [open, setOpen] = useState(false);
  const left = v.left === null ? null : percent(v.left);
  const about = v.reading && !v.reading.exact ? "about " : "";
  const sent = chat ? `${n(chat.stats.sent)} sent` : "";
  const time = chat && chat.stats.sent ? spent(chat.activeMs) : "";
  const name = model ? resolveSaved(model, cachedLists()).name : "";
  const s = v.reading?.sizes;

  return (
    <>
      <button
        type="button"
        className="cc-ctx cc-counsel-mx"
        data-level={v.level}
        data-context-meter
        onClick={() => setOpen(true)}
        aria-haspopup="dialog"
        aria-label={[
          left === null ? "Chat memory: not measured yet" : `Chat memory: ${about}${left}% left`,
          chat && `${n(chat.stats.sent)} messages sent`, time && `${time} in this conversation`,
        ].filter(Boolean).join(", ") + ". Show details"}
      >
        <span className="cc-ctx-text" aria-hidden>
          {left !== null && <b>{left}% left</b>}
          {sent && <span>{sent}</span>}
          {time && <span>{time}</span>}
        </span>
        {/* Last, so the bar's end is where the worm is. */}
        <span className="cc-ctx-track" aria-hidden>
          <span className="cc-ctx-plain"><span className="cc-ctx-fill" style={{ transform: `scaleX(${v.left ?? 1})` }} /></span>
          <LivingBar theme={themeId} left={v.left} level={v.level} bridge={bridge} worm={worm} calm={calm} />
        </span>
      </button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>{left === null ? "Room in this chat" : `${about ? "About " : ""}${left}% of the room is left`}</DialogTitle>
            <DialogDescription>
              {v.reading
                ? `For the last reply ${name || "the model"} read ${about}${tokens(v.reading.tokens)} tokens${v.limit ? ` and can hold ${tokens(v.limit)}` : ". How much it can hold is not published"}. A token is about three quarters of a word.`
                : "Send a message and this fills in. It shows how much the model reads for each reply, and how much more it can hold."}
            </DialogDescription>
          </DialogHeader>
          {v.reading && (
            <ul className="cc-ctx-parts" data-level={v.level}>
              {meterParts(v.reading).map((p) => (
                <li key={p.label}>
                  <span>{p.label}</span><span>{tokens(p.tokens)}</span>
                  <i style={{ width: `${Math.max(1, (100 * p.tokens) / v.reading!.tokens)}%` }} aria-hidden />
                </li>
              ))}
            </ul>
          )}
          {v.left !== null && <p className="text-sm text-foreground">{advice(v)}</p>}
          {s && s.summarised > 0 && (
            <p className="text-sm text-muted-foreground">
              A long chat does not fill this up. The newest {s.wholeMessages} messages go to the model whole. Older ones go as a short summary.
            </p>
          )}
          {chat && chat.stats.sent > 0 && (
            <dl className="cc-ctx-facts">
              <div><dt>You sent</dt><dd>{n(chat.stats.sent)}</dd></div>
              <div><dt>Replies</dt><dd>{n(chat.stats.replies)}</dd></div>
              <div><dt>Time talking</dt><dd>{spent(chat.activeMs)}</dd></div>
              <div><dt>Started</dt><dd>{new Date(chat.stats.firstAt).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" })}</dd></div>
            </dl>
          )}
        </DialogContent>
      </Dialog>
    </>
  );
};

export default React.memo(ContextMeter);
