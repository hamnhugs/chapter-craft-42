import React, { useState } from "react";
import { buys, verdict, type Shop } from "@/lib/shops";
import type { MarketModel } from "@/lib/modelMarket";
import type { Spend } from "@/lib/modelSpend";
import { providerLabel } from "@/lib/providers/registry";
import PageBlock from "./PageBlock";

const PAY = [1, 6, 10, 20] as const;
const SHOPS: Shop[] = ["vercel", "openrouter"];

/** What your money buys: one book for each shop that sells this model. */
const DollarBook: React.FC<{
  m: MarketModel;
  /** The same model in the other shop, if it is there. */
  twin: MarketModel | null;
  basis: { inTok: number; outTok: number };
  spend: Record<string, Spend>;
  onSwitch: (m: MarketModel) => void;
}> = ({ m, twin, basis, spend, onSwitch }) => {
  const [pay, setPay] = useState<number>(() => { try { return Number(localStorage.getItem("cc-pay")) || 1; } catch { return 1; } });
  const pick = (v: number) => { setPay(v); try { localStorage.setItem("cc-pay", String(v)); } catch { /* private mode */ } };
  const books = SHOPS.flatMap((shop) => {
    const model = m.provider === shop ? m : twin?.provider === shop ? twin : null;
    const b = model && buys(model, pay, basis);
    return b ? [{ model: model!, ...b }] : [];
  });
  if (!books.length) return null;
  const most = Math.max(...books.map((b) => b.replies));
  const best = books.find((b) => b.replies === most)!;

  return (
    <div className="mp-dollar">
      <div className="mp-dollar-head">
        <h4>What your money buys</h4>
        <div className="mp-seg" role="group" aria-label="You pay">
          {PAY.map((v) => <button key={v} type="button" aria-pressed={pay === v} onClick={() => pick(v)}>${v}</button>)}
        </div>
      </div>
      {books.map((b) => (
        <div key={b.shop} className="mp-shop">
          <p>
            <b>{b.replies ? `${b.replies.toLocaleString("en-US")} ${b.replies === 1 ? "reply" : "replies"}` : "Not sold"}</b>
            <span> {b.replies ? `on ${providerLabel(b.shop)}` : `on ${providerLabel(b.shop)} for $${pay}`}</span>
            {twin && b.model.id !== m.id && <button type="button" className="mp-link" onClick={() => onSwitch(b.model)}>See it on {providerLabel(b.shop)}</button>}
          </p>
          {b.replies > 0 && <PageBlock seed={m.slug ?? m.id} pages={b.replies} most={most} eaten={spend[b.model.id]?.replies ?? 0} worm={b === best} />}
        </div>
      ))}
      {twin && <p className="mp-body">{verdict(m, twin, pay, basis)}</p>}
      <p className="mp-fine">
        Every page is a reply; the worm eats the ones you have had. {books.some((b) => b.shop === "openrouter") && "OpenRouter keeps 5.5% of a card payment, at least $0.80. "}
        {books.some((b) => b.shop === "vercel") && "Vercel adds no fee of its own, but may pass on a card processing fee it doesn't publish."}
      </p>
    </div>
  );
};

export default DollarBook;
