import React, { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import {
  allSponsors, removeSponsor, saveSponsor, sponsorImageUrl, sponsorStats, uploadSponsorImage, type Sponsor, type SponsorStats,
} from "@/lib/sponsors";

const blank = { business_name: "", headline: "", body: "", link_url: "", image_path: null as string | null, weight: 1, starts_on: "", ends_on: "" };

/** Admin: the local businesses that pay for free mode, and what they got. */
const AdminSponsors: React.FC = () => {
  const [list, setList] = useState<Sponsor[] | null>(null);
  const [stats, setStats] = useState<Map<string, SponsorStats>>(new Map());
  const [form, setForm] = useState<typeof blank & { id?: string }>(blank);
  const [busy, setBusy] = useState(false);
  const [missing, setMissing] = useState(false);

  const load = useCallback(async () => {
    try {
      const [l, st] = await Promise.all([allSponsors(), sponsorStats(30)]);
      setList(l); setStats(st); setMissing(false);
    } catch { setMissing(true); }
  }, []);
  useEffect(() => { void load(); }, [load]);

  if (missing) return <p className="text-sm text-on-surface-variant">This needs the database update 20270102180000_house_free_mode.sql. Ask Lovable to apply it.</p>;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      await saveSponsor({ ...form, link_url: form.link_url || null });
      toast.success(form.id ? "Sponsor updated" : "Sponsor added");
      setForm(blank);
      await load();
    } catch (err) { toast.error((err as Error).message || "That did not save"); } finally { setBusy(false); }
  };
  const upload = async (file: File | undefined) => {
    if (!file) return;
    if (file.size > 2_000_000) { toast.error("Pictures up to 2 MB, please."); return; }
    setBusy(true);
    try { const path = await uploadSponsorImage(file); setForm((f) => ({ ...f, image_path: path })); }
    catch (err) { toast.error((err as Error).message || "The picture did not upload"); } finally { setBusy(false); }
  };
  const toggle = async (s: Sponsor) => {
    try { await saveSponsor({ ...s, active: !s.active }); await load(); } catch (err) { toast.error((err as Error).message || "That did not save"); }
  };
  const remove = async (s: Sponsor) => {
    if (!window.confirm(`Remove ${s.business_name} and its counts for good?`)) return;
    try { await removeSponsor(s.id); await load(); } catch (err) { toast.error((err as Error).message || "That did not remove"); }
  };
  const img = sponsorImageUrl(form.image_path);

  return (
    <div className="grid gap-10 lg:grid-cols-[22rem_1fr]">
      <form onSubmit={submit} className="space-y-4">
        <h2 className="font-headline text-lg font-bold">{form.id ? "Edit sponsor" : "Add a sponsor"}</h2>
        <p className="text-sm text-on-surface-variant">Shown to people on free mode, one at a time, labelled Sponsored.</p>
        <div className="space-y-1.5"><Label htmlFor="sp-name">Business name</Label>
          <Input id="sp-name" required maxLength={80} value={form.business_name} onChange={(e) => setForm((f) => ({ ...f, business_name: e.target.value }))} /></div>
        <div className="space-y-1.5"><Label htmlFor="sp-head">Headline</Label>
          <Input id="sp-head" maxLength={120} value={form.headline} onChange={(e) => setForm((f) => ({ ...f, headline: e.target.value }))} placeholder="10% off for readers this month" /></div>
        <div className="space-y-1.5"><Label htmlFor="sp-body">A line or two</Label>
          <Input id="sp-body" maxLength={240} value={form.body} onChange={(e) => setForm((f) => ({ ...f, body: e.target.value }))} /></div>
        <div className="space-y-1.5"><Label htmlFor="sp-link">Link (https)</Label>
          <Input id="sp-link" type="url" pattern="https://.*" value={form.link_url} onChange={(e) => setForm((f) => ({ ...f, link_url: e.target.value }))} /></div>
        <div className="space-y-1.5"><Label htmlFor="sp-img">Picture (optional, up to 2 MB)</Label>
          <Input id="sp-img" type="file" accept="image/png,image/jpeg,image/webp,image/gif" onChange={(e) => void upload(e.target.files?.[0])} />
          {img && <img src={img} alt="" className="mt-2 h-16 rounded-lg object-cover" />}</div>
        <div className="grid grid-cols-3 gap-3">
          <div className="space-y-1.5"><Label htmlFor="sp-w">Share</Label>
            <Input id="sp-w" type="number" min={1} max={10} value={form.weight} onChange={(e) => setForm((f) => ({ ...f, weight: Number(e.target.value) }))} /></div>
          <div className="space-y-1.5"><Label htmlFor="sp-from">From</Label>
            <Input id="sp-from" type="date" value={form.starts_on} onChange={(e) => setForm((f) => ({ ...f, starts_on: e.target.value }))} /></div>
          <div className="space-y-1.5"><Label htmlFor="sp-to">Until</Label>
            <Input id="sp-to" type="date" value={form.ends_on} onChange={(e) => setForm((f) => ({ ...f, ends_on: e.target.value }))} /></div>
        </div>
        <div className="flex gap-2">
          <Button type="submit" disabled={busy}>{form.id ? "Save" : "Add"}</Button>
          {form.id && <Button type="button" variant="outline" onClick={() => setForm(blank)}>Cancel</Button>}
        </div>
      </form>
      <section>
        <h2 className="mb-4 font-headline text-lg font-bold">Sponsors</h2>
        {list?.length === 0 && <p className="text-sm text-on-surface-variant">No sponsors yet. Free mode shows nothing in their place.</p>}
        <ul className="divide-y divide-outline-variant/30">
          {list?.map((s) => {
            const st = stats.get(s.id);
            return (
              <li key={s.id} className={`flex flex-wrap items-center gap-3 py-3 ${s.active ? "" : "opacity-60"}`}>
                <div className="min-w-0 flex-1">
                  <p className="font-semibold">{s.business_name}</p>
                  <p className="text-xs text-on-surface-variant">
                    Last 30 days: {st?.views ?? 0} views, {st?.taps ?? 0} taps. Today: {st?.views_today ?? 0} views, {st?.taps_today ?? 0} taps.
                  </p>
                </div>
                <Switch checked={s.active} onCheckedChange={() => void toggle(s)} aria-label={s.active ? "Pause" : "Show"} />
                <Button size="sm" variant="outline" onClick={() => setForm({
                  id: s.id, business_name: s.business_name, headline: s.headline, body: s.body, link_url: s.link_url ?? "",
                  image_path: s.image_path, weight: s.weight, starts_on: s.starts_on ?? "", ends_on: s.ends_on ?? "",
                })}>Edit</Button>
                <Button size="sm" variant="outline" onClick={() => void remove(s)}>Remove</Button>
              </li>
            );
          })}
        </ul>
      </section>
    </div>
  );
};

export default AdminSponsors;
