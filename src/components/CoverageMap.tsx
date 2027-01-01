import React, { useState } from "react";
import { useCoverage } from "@/hooks/useReadingTimer";
import { coverage } from "@/lib/coverage/store";
import type { ChapterCoverage } from "@/lib/coverage/marks";
import { say, type Range } from "@/lib/coverage/ranges";
import type { BookDocument } from "@/types/library";

const SAYS: Record<ChapterCoverage["state"], string> = { read: "Read", part: "Partly read", talked: "Talked about", none: "Not yet" };
const ICON: Record<ChapterCoverage["state"], string> = { read: "check_circle", part: "timelapse", talked: "forum", none: "radio_button_unchecked" };
const FEW = 6;

/** The whole book as one bar: solid where it was read, striped where it was
 *  only talked about, empty where neither. */
const Bar: React.FC<{ pages: number; read: Range[]; talked: Range[]; label: string }> = ({ pages, read, talked, label }) => (
  <div role="img" aria-label={label} className="relative h-3 w-full overflow-hidden rounded-full bg-surface-container-highest">
    {([["talked", talked], ["read", read]] as const).flatMap(([kind, rs]) => rs.map(([a, b]) => (
      <span
        key={`${kind}${a}`}
        className={`absolute inset-y-0 ${kind === "read" ? "bg-primary" : "cc-cover-talked"}`}
        // A single page of a long book still has to be visible.
        style={{ left: `${((a - 1) / pages) * 100}%`, width: `max(2px, ${((b - a + 1) / pages) * 100}%)` }}
      />
    )))}
  </div>
);

/** What of this book has been covered, chapter by chapter, and the way to put
 *  it right when the record is wrong. */
const CoverageMap: React.FC<{ book: BookDocument; onOpen: (page: number) => void; /** The page it was left on. */ place: number }> = ({ book, onOpen, place }) => {
  useCoverage();
  const [all, setAll] = useState(false);
  const c = coverage.of(book);
  if (!c.pages) return null;
  const upTo: Range = [1, Math.min(place, c.pages)];
  const canCatchUp = place > 1 && c.pagesRead < upTo[1] * 0.9;
  const rows = all ? c.chapters : c.chapters.slice(0, FEW);
  const set = (from: number, to: number, read: boolean) => (read ? coverage.add(book.id, "told", [[from, to]]) : coverage.forget(book.id, [[from, to]]));

  return (
    <section className="rounded-xl bg-surface-container-high p-3" aria-label="What you have covered">
      <div className="flex items-baseline justify-between gap-2 text-xs font-bold text-foreground">
        <span>What you've covered</span>
        <span className="font-medium tabular-nums text-on-surface-variant">{c.pagesRead} of {c.pages} pages read</span>
      </div>
      <div className="mt-2">
        <Bar pages={c.pages} read={c.read} talked={c.talked} label={`${c.pct}% read${c.talked.length ? `, pages ${say(c.talked)} talked about in Chat` : ""}`} />
      </div>
      {(c.talked.length > 0 || c.guessed.length > 0) && (
        <p className="mt-1.5 text-xs text-on-surface-variant">
          {c.talked.length > 0 && <><span className="cc-cover-talked mr-1 inline-block h-2 w-3 rounded-sm align-middle" aria-hidden />Talked about in Chat. </>}
          {c.guessed.length > 0 && <>Pages {say(c.guessed, 4)} are a guess from the time you spent.</>}
        </p>
      )}
      {canCatchUp && (
        <button type="button" className="mt-2 min-h-10 rounded-lg px-3 text-sm font-medium text-accent hover:bg-accent/10" onClick={() => set(upTo[0], upTo[1], true)}>
          I've read up to page {upTo[1]}
        </button>
      )}
      {rows.length > 0 && (
        <ul className="mt-2 divide-y divide-outline-variant/20">
          {rows.map((ch) => (
            <li key={ch.id} className="flex items-center gap-2">
              <span className={`material-symbols-outlined text-[18px] ${ch.state === "none" ? "text-on-surface-variant" : "text-primary"}`} aria-hidden>{ICON[ch.state]}</span>
              <button type="button" onClick={() => onOpen(ch.state === "part" ? ch.read[0][1] + 1 <= ch.to ? ch.read[0][1] + 1 : ch.from : ch.from)} className="min-w-0 flex-1 py-2 text-left" title={`Open ${ch.name}`}>
                <span className="block truncate text-sm text-foreground">{ch.name}</span>
                <span className="block text-xs text-on-surface-variant">{SAYS[ch.state]}{ch.state === "part" ? ` · pages ${say(ch.read, 3)}` : ""}</span>
              </button>
              <button
                type="button"
                onClick={() => set(ch.from, ch.to, ch.state !== "read")}
                aria-label={ch.state === "read" ? `Mark ${ch.name} as not read` : `Mark ${ch.name} as read`}
                className="min-h-10 shrink-0 rounded-lg px-2 text-xs font-medium text-accent hover:bg-accent/10"
              >
                {ch.state === "read" ? "Mark unread" : "Mark read"}
              </button>
            </li>
          ))}
        </ul>
      )}
      {c.chapters.length > FEW && (
        <button type="button" aria-expanded={all} className="min-h-10 rounded-lg px-2 text-sm font-medium text-accent hover:bg-accent/10" onClick={() => setAll(!all)}>
          {all ? "Fewer chapters" : `All ${c.chapters.length} chapters`}
        </button>
      )}
    </section>
  );
};

export default CoverageMap;
