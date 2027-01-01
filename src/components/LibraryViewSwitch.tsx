import React, { useRef } from "react";
import { LIBRARY_VIEWS, type LibraryView } from "@/lib/libraryView";

/** Shelves, covers or a list. One control, in one place, in every view. */
const LibraryViewSwitch: React.FC<{ view: LibraryView; onView: (v: LibraryView) => void }> = ({ view, onView }) => {
  const row = useRef<HTMLDivElement>(null);
  const at = LIBRARY_VIEWS.findIndex((v) => v.id === view);
  const step = (by: number) => {
    const n = (at + by + LIBRARY_VIEWS.length) % LIBRARY_VIEWS.length;
    onView(LIBRARY_VIEWS[n].id);
    row.current?.querySelectorAll<HTMLElement>("[role=radio]")[n]?.focus();
  };
  return (
    <div
      ref={row}
      role="radiogroup"
      aria-label="How to show your library"
      className="cc-view-switch"
      style={{ "--at": at } as React.CSSProperties}
      onKeyDown={(e) => {
        const by = e.key === "ArrowRight" || e.key === "ArrowDown" ? 1 : e.key === "ArrowLeft" || e.key === "ArrowUp" ? -1 : 0;
        if (by) { e.preventDefault(); step(by); }
      }}
    >
      <span className="cc-view-thumb" aria-hidden />
      {LIBRARY_VIEWS.map((v) => (
        <button key={v.id} type="button" role="radio" data-no-sticker aria-checked={v.id === view} tabIndex={v.id === view ? 0 : -1} title={v.says} onClick={() => onView(v.id)}>
          {v.label}
        </button>
      ))}
    </div>
  );
};

export default LibraryViewSwitch;
