import React, { useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/hooks/useAuth";
import { checkCredits, claimCredits, dollars, useCredits } from "@/lib/credits";

/** Back from paying for credits: read the payment from Stripe, and say so. */
const CreditsIn: React.FC = () => {
  const { user } = useAuth();
  const c = useCredits();
  const [state, setState] = useState<"looking" | "in" | "late">("looking");
  const [again, setAgain] = useState(0);
  useEffect(() => {
    if (!user) return;
    let live = true;
    setState("looking");
    void (async () => {
      const added = await claimCredits().catch(() => 0);
      const now = await checkCredits(user.id);
      // Already counted (this page opened twice) is just as good.
      if (live) setState(added || (now?.usd ?? 0) > 0 ? "in" : "late");
    })();
    return () => { live = false; };
  }, [user, again]);
  return (
    <div className="flex flex-col items-center justify-center min-h-dvh bg-background px-6 text-center gap-5" role="status">
      <span className="material-symbols-outlined text-6xl text-primary" aria-hidden>{state === "late" ? "hourglass_top" : "toll"}</span>
      <h1 className="font-headline text-4xl text-foreground">{state === "in" ? "Your credits are in" : state === "late" ? "Not here yet" : "One moment"}</h1>
      <p className="text-on-surface-variant text-sm max-w-sm">
        {state === "in" ? `You have ${dollars(c?.usd ?? 0)} to use. Nothing renews.` : state === "late" ? "The payment hasn't shown up yet. Give it a minute and look again. You won't be charged twice." : "Looking for your payment."}
      </p>
      {state === "late" && <Button size="lg" onClick={() => setAgain((n) => n + 1)}>Look again</Button>}
      <Button asChild size="lg" variant={state === "late" ? "outline" : "default"}><Link to="/">Back to BookWorm</Link></Button>
    </div>
  );
};

/**
 * Payment success is currently a neutral landing page: billing is disabled
 * and every signed-in user has full access. Flip OPEN_ACCESS off in
 * src/lib/openAccess.ts to restore the Stripe verification flow.
 */
const PaymentSuccess: React.FC = () => {
  const [params] = useSearchParams();
  if (params.get("credits")) return <CreditsIn />;
  return (
    <div className="flex flex-col items-center justify-center min-h-dvh bg-background px-6 text-center gap-5">
      <span
        className="material-symbols-outlined text-6xl text-primary"
        style={{ fontVariationSettings: "'FILL' 1" }}
      >
        verified
      </span>
      <h1 className="font-headline text-4xl text-foreground">You're all set</h1>
      <p className="text-on-surface-variant text-sm max-w-sm">
        Everything is open right now — no payment needed. Unlimited notebooks,
        Deep Research, and every Pro feature are yours to use.
      </p>
      <Button asChild size="lg" className="mt-2">
        <Link to="/">Start exploring</Link>
      </Button>
    </div>
  );
};

export default PaymentSuccess;
