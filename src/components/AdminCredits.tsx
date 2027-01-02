import React, { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { useAuth } from "@/hooks/useAuth";
import { fetchAdminCredits, saveAdminCredits, type AdminCredits as Settings } from "@/lib/adminApi";
import { checkCredits, pretendPack } from "@/lib/credits";

/** Admin: credit packs, paid once instead of a monthly plan. Test payments only. */
const AdminCredits: React.FC = () => {
  const { user } = useAuth();
  const [s, setS] = useState<Settings | null>(null);
  const [missing, setMissing] = useState(false);
  const load = useCallback(async () => {
    try { setS(await fetchAdminCredits()); setMissing(false); } catch { setMissing(true); }
  }, []);
  useEffect(() => { void load(); }, [load]);
  if (missing) return <p className="text-sm text-on-surface-variant">Credit packs need the database update 20270105120000_credits.sql. Ask Lovable to apply it.</p>;
  if (!s) return null;
  const set = (p: Partial<Settings>) => setS((x) => (x ? { ...x, ...p } : x));
  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    try { await saveAdminCredits(s); toast.success("Saved"); await load(); if (user) void checkCredits(user.id); }
    catch (err) { toast.error((err as Error).message || "That did not save"); }
  };
  const pretend = async () => {
    try { await pretendPack(); toast.success("A pretend pack is on your account."); await load(); if (user) void checkCredits(user.id); }
    catch (err) { toast.error((err as Error).message); }
  };
  const num = (id: string, label: string, value: number, on: (n: number) => void, step = "0.01") => (
    <div className="space-y-1.5"><Label htmlFor={id}>{label}</Label><Input id={id} type="number" min={0} step={step} value={value} onChange={(e) => on(Number(e.target.value))} /></div>
  );
  return (
    <form onSubmit={save} className="mt-10 max-w-xl space-y-5 border-t border-outline-variant/15 pt-8">
      <div>
        <h2 className="font-headline text-lg font-bold">Credit packs</h2>
        <p className="text-sm text-on-surface-variant">
          Paid once, in place of a monthly plan. Test payments only: a live Stripe key is refused, so nobody's card can be charged.
          {" "}{s.packs} sold. {`$${s.owed.toFixed(2)}`} of credits still to be used by everyone.
        </p>
      </div>
      <div className="flex items-center justify-between gap-4">
        <Label htmlFor="cr-on">Show credit packs</Label>
        <Switch id="cr-on" checked={s.enabled} onCheckedChange={(enabled) => set({ enabled })} />
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        {num("cr-price", "A pack costs, in dollars", s.price_cents / 100, (n) => set({ price_cents: Math.round(n * 100) }))}
        {num("cr-worth", "Worth, in dollars of model use", s.pack_usd, (pack_usd) => set({ pack_usd }))}
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="cr-model">The model credits buy (an OpenRouter id)</Label>
        <Input id="cr-model" value={s.model} onChange={(e) => set({ model: e.target.value.trim() })} placeholder="maker/model" autoCapitalize="off" spellCheck={false} />
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        {num("cr-in", "Its price per million words in (tokens)", s.price_in, (price_in) => set({ price_in }))}
        {num("cr-out", "And per million out", s.price_out, (price_out) => set({ price_out }))}
      </div>
      <div className="flex flex-wrap gap-2">
        <Button type="submit">Save</Button>
        <Button type="button" variant="outline" onClick={() => void pretend()}>Give me a pretend pack</Button>
      </div>
    </form>
  );
};

export default AdminCredits;
