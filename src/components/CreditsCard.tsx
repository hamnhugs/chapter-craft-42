import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { openExternal } from "@/components/PricingDialog";
import { useAuth } from "@/hooks/useAuth";
import { buyCredits, canBuyCredits, creditsAnswer, checkCredits, claimCredits, dollars, priceOf, spendCredits, useCredits } from "@/lib/credits";
import { useStarter } from "@/lib/starter";

/** What you have, and one button for more. Nothing renews. Shows only once
 *  credits are switched on. `offer` is the small one under a used-up day. */
export default function CreditsCard({ offer }: { offer?: boolean }) {
  const { user } = useAuth();
  const c = useCredits();
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (user) void checkCredits(user.id); }, [user]);
  if (!c?.enabled || (offer && !canBuyCredits(c))) return null;

  const buy = async () => {
    setBusy(true);
    try { openExternal(await buyCredits()); }
    catch (e) { toast.error((e as Error).message); }
    finally { setBusy(false); }
  };
  const claim = async () => {
    setBusy(true);
    try {
      const n = await claimCredits();
      if (user) await checkCredits(user.id);
      toast[n ? "success" : "info"](n ? "Your credits are in." : "No new payment found.");
    } catch (e) { toast.error((e as Error).message); }
    finally { setBusy(false); }
  };
  const button = canBuyCredits(c) && (
    <Button onClick={() => void buy()} disabled={busy} className="h-11">Get {priceOf(c)} of credits</Button>
  );

  if (offer) {
    return (
      <div className="mx-auto flex max-w-md flex-wrap items-center justify-between gap-3 rounded-2xl border border-outline-variant/20 bg-surface-container-low p-4 text-sm">
        <p className="min-w-0 flex-1 basis-48"><b className="text-foreground">Keep going today.</b> <span className="text-on-surface-variant">Pay once, use it as you chat. Not a subscription.</span></p>
        {button}
      </div>
    );
  }
  return (
    <div className="space-y-3 text-sm">
      <p><span className="font-headline text-2xl font-bold tabular-nums text-foreground">{dollars(c.usd)}</span> <span className="text-on-surface-variant">of credits left</span></p>
      <p className="text-on-surface-variant">Credits get you answers from a stronger model. They are used up as you chat and don't run out with time. Without them, free mode carries on. No subscription.</p>
      {c.usd > 0 && (
        <label className="flex items-center justify-between gap-4">
          <span className="font-medium text-foreground">Use my credits</span>
          <Switch checked={c.using} onCheckedChange={(on) => void spendCredits(on).catch(() => toast.error("That did not save. Try again."))} aria-label="Use my credits" />
        </label>
      )}
      <div className="flex flex-wrap items-center gap-2">
        {button}
        {canBuyCredits(c) && <Button variant="ghost" size="sm" disabled={busy} onClick={() => void claim()}>I paid, but it isn't here</Button>}
      </div>
    </div>
  );
}

/** Under the chat, once today's free questions are gone. */
export function KeepGoing() {
  const starter = useStarter();
  const c = useCredits();
  return starter && !starter.open && !creditsAnswer(c) ? <CreditsCard offer /> : null;
}
