// A local sponsor, shown to people on free mode (lib/sponsors.ts). Plainly
// labelled, one at a time, counted once each time it is shown.
import React, { useEffect, useRef, useState } from "react";
import { activeSponsors, countSponsor, pickSponsor, safeLink, sponsorImageUrl, type Sponsor } from "@/lib/sponsors";

export const SponsorSlot: React.FC<{ turn: number }> = ({ turn }) => {
  const [sponsor, setSponsor] = useState<Sponsor | null>(null);
  const counted = useRef<string | null>(null);
  useEffect(() => {
    let live = true;
    void activeSponsors().then((list) => { if (live) setSponsor(pickSponsor(list, turn)); });
    return () => { live = false; };
  }, [turn]);
  useEffect(() => {
    const key = sponsor ? `${sponsor.id}:${turn}` : null;
    if (sponsor && counted.current !== key) { counted.current = key; countSponsor(sponsor.id); }
  }, [sponsor, turn]);
  if (!sponsor) return null;
  const img = sponsorImageUrl(sponsor.image_path);
  const link = safeLink(sponsor.link_url);
  const inner = (
    <div className="flex items-center gap-3 rounded-xl border border-outline-variant/20 bg-surface-container-low px-3 py-2">
      {img && <img src={img} alt="" loading="lazy" className="w-12 h-12 rounded-lg object-cover shrink-0" />}
      <div className="min-w-0 flex-1">
        <p className="text-[10px] uppercase tracking-widest text-on-surface-variant/80">Sponsored · keeps BookWorm free</p>
        <p className="text-sm font-semibold text-foreground truncate">{sponsor.headline || sponsor.business_name}</p>
        {sponsor.body && <p className="text-xs text-on-surface-variant line-clamp-2">{sponsor.body}</p>}
        {sponsor.headline && <p className="text-[11px] text-on-surface-variant/80 truncate">{sponsor.business_name}</p>}
      </div>
    </div>
  );
  return (
    <aside aria-label={`Sponsored by ${sponsor.business_name}`} className="my-2">
      {link ? (
        <a href={link} target="_blank" rel="noopener noreferrer sponsored" onClick={() => countSponsor(sponsor.id, true)} className="block hover:opacity-90 transition-opacity">
          {inner}
        </a>
      ) : inner}
    </aside>
  );
};
