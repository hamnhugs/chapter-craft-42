import React, { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { fetchAdminFreeMode, saveAdminFreeMode, type AdminFreeMode as Settings } from "@/lib/adminApi";

const usd = (n: number) => `$${n.toFixed(2)}`;

/** Admin: free mode for everyone, on the house's key, within a daily allowance. */
const AdminFreeMode: React.FC = () => {
  const [s, setS] = useState<Settings | null>(null);
  const [models, setModels] = useState("");
  const [missing, setMissing] = useState(false);

  const load = useCallback(async () => {
    try {
      const got = await fetchAdminFreeMode();
      setS(got);
      setModels(got?.models.join("\n") ?? "");
      setMissing(false);
    } catch { setMissing(true); }
  }, []);
  useEffect(() => { void load(); }, [load]);

  if (missing) return <p className="text-sm text-on-surface-variant">This needs the database update 20270102180000_house_free_mode.sql. Ask Lovable to apply it.</p>;
  if (!s) return null;
  const set = (p: Partial<Settings>) => setS((x) => (x ? { ...x, ...p } : x));

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await saveAdminFreeMode({ ...s, models: models.split(/[\s,]+/).map((m) => m.trim()).filter(Boolean) });
      toast.success("Saved");
      await load();
    } catch (err) { toast.error((err as Error).message || "That did not save"); }
  };

  return (
    <form onSubmit={save} className="max-w-xl space-y-5">
      <div>
        <h2 className="font-headline text-lg font-bold">Free mode</h2>
        <p className="text-sm text-on-surface-variant">
          People without a key of their own chat on your key, with the models you pick here. They never see a key, a company or a model name.
          Today: {usd(s.spent_today)} from {s.people_today} {s.people_today === 1 ? "person" : "people"}. The monthly cap is under Messages &amp; free questions.
        </p>
      </div>
      <div className="flex items-center justify-between gap-4">
        <Label htmlFor="fm-on">Free every day (off: only the first free questions)</Label>
        <Switch id="fm-on" checked={s.ongoing} onCheckedChange={(ongoing) => set({ ongoing })} />
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="space-y-1.5">
          <Label htmlFor="fm-q">Questions per person per day</Label>
          <Input id="fm-q" type="number" min={0} max={1000} value={s.questions_day} onChange={(e) => set({ questions_day: Number(e.target.value) })} />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="fm-usd">Most one person may cost per day, in dollars</Label>
          <Input id="fm-usd" type="number" min={0} max={10} step="0.01" value={s.usd_day_each} onChange={(e) => set({ usd_day_each: Number(e.target.value) })} />
        </div>
      </div>
      <div className="space-y-1.5">
        <Label>Which key pays</Label>
        <div className="flex gap-2">
          <Button type="button" size="sm" variant={s.upstream === "openrouter" ? "default" : "outline"} onClick={() => set({ upstream: "openrouter" })}>My OpenRouter key</Button>
          <Button type="button" size="sm" variant={s.upstream === "gateway" ? "default" : "outline"} onClick={() => set({ upstream: "gateway" })}>The built-in gateway</Button>
        </div>
        <p className="text-xs text-on-surface-variant">Your OpenRouter key is the server secret OPENROUTER_HOUSE_KEY. It never reaches anyone's browser.</p>
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="fm-models">Models, best first (OpenRouter ids, one per line; the next answers when one can't)</Label>
        <textarea
          id="fm-models"
          rows={4}
          value={models}
          onChange={(e) => setModels(e.target.value)}
          placeholder={"google/gemini-3.5-flash-lite\ndeepseek/deepseek-v4-flash"}
          className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm font-mono"
        />
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="space-y-1.5">
          <Label htmlFor="fm-in">Highest input price, $ per million tokens</Label>
          <Input id="fm-in" type="number" min={0} step="0.01" value={s.price_in} onChange={(e) => set({ price_in: Number(e.target.value) })} />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="fm-out">Highest output price, $ per million tokens</Label>
          <Input id="fm-out" type="number" min={0} step="0.01" value={s.price_out} onChange={(e) => set({ price_out: Number(e.target.value) })} />
        </div>
      </div>
      <p className="text-xs text-on-surface-variant">The prices set aside the most a request could cost before it runs; OpenRouter's own bill replaces that afterwards. Use the dearest of your models.</p>
      <Button type="submit">Save</Button>
    </form>
  );
};

export default AdminFreeMode;
