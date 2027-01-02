import React, { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { fetchAdminBackground, pickBackgroundModels, saveAdminBackground, type AdminBackground as State, type BackgroundJobState, type BackgroundModel } from "@/lib/adminApi";
import { BACKGROUND_JOBS, type BackgroundJob } from "../../supabase/functions/_shared/background-jobs";

const FROM = { openrouter: "OpenRouter", gemini: "Gemini", nvidia: "NVIDIA" } as const;

/** "just now", "5 minutes ago", "in 12 minutes", "3 days ago". */
export function ago(iso: string | null | undefined, now = Date.now()): string {
  if (!iso) return "never";
  const s = Math.round((now - Date.parse(iso)) / 1000), n = Math.abs(s);
  if (n < 60) return s < 0 ? "in a moment" : "just now";
  const [v, unit] = n < 3600 ? [Math.round(n / 60), "minute"] : n < 86_400 ? [Math.round(n / 3600), "hour"] : [Math.round(n / 86_400), "day"];
  const words = `${v} ${unit}${v === 1 ? "" : "s"}`;
  return s < 0 ? `in ${words}` : `${words} ago`;
}

/** The model a job would get if it ran this minute: the first one awake. */
export function modelNow(job: BackgroundJob, models: BackgroundModel[], now = Date.now()): BackgroundModel | null {
  return models.find((m) => (!job.vision || m.vision) && (!m.resting_until || Date.parse(m.resting_until) <= now)) ?? null;
}

const nameOf = (id: string | null, models: BackgroundModel[]) => (id ? models.find((m) => m.model === id)?.label || id : "");

const Job: React.FC<{ job: BackgroundJob; st?: BackgroundJobState; s: State }> = ({ job, st, s }) => {
  const now = modelNow(job, s.models);
  const isPick = job.id === "pick-models", isTry = job.id === "try-again";
  const last = isPick ? s.settings.picked_at : isTry ? s.settings.ticked_at : st?.last_at ?? null;
  // Solved since: the last answer is newer than the last failure.
  const bad = st?.failed_at && (!st.last_at || st.failed_at > st.last_at);
  return (
    <li className="py-4">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4">
        <h3 className="font-semibold">{job.name}</h3>
        <p className="text-xs text-on-surface-variant">{job.when}</p>
      </div>
      <p className="mt-1 text-sm">{job.what}</p>
      <p className="text-sm text-on-surface-variant">{job.why}</p>
      <dl className="mt-2 grid gap-x-6 gap-y-1 text-xs text-on-surface-variant sm:grid-cols-3">
        <div><dt className="inline font-semibold">Model now: </dt><dd className="inline">
          {job.plain ? "none needed" : isPick ? s.settings.picker_model || "the smartest free one" : !s.settings.enabled ? "the person's own, or the old built-in one" : now ? `${now.label || now.model} (${FROM[now.provider]})` : "none awake, so it waits"}
        </dd></div>
        <div><dt className="inline font-semibold">Last run: </dt><dd className="inline">{ago(last)}{st?.last_model ? ` on ${nameOf(st.last_model, s.models)}` : ""}</dd></div>
        <div><dt className="inline font-semibold">Today: </dt><dd className="inline">{isPick || isTry ? "on its own clock" : `${st?.today ?? 0} done or tried, ${st?.waiting ?? 0} waiting`}</dd></div>
      </dl>
      {isPick && s.settings.pick_notes && <p className="mt-1 text-xs text-on-surface-variant">{s.settings.pick_notes}</p>}
      {st?.failed_at && (
        <p className={`mt-1 text-xs ${bad ? "text-destructive" : "text-on-surface-variant"}`}>
          {bad ? "Last failure" : "Last failure, solved since"}: {ago(st.failed_at)}. {st.failed_why}
          {bad && st.failed_status === "waiting" && st.next_try_at ? ` Trying again ${ago(st.next_try_at)}.` : ""}
        </p>
      )}
    </li>
  );
};

/** Admin: everything BookWorm does by itself, on which free model, and how it went. */
const AdminBackground: React.FC = () => {
  const [s, setS] = useState<State | null>(null);
  const [missing, setMissing] = useState(false);
  const [busy, setBusy] = useState(false);
  const load = useCallback(async () => {
    try { setS(await fetchAdminBackground()); setMissing(false); } catch { setMissing(true); }
  }, []);
  useEffect(() => { void load(); }, [load]);

  if (missing) return <p className="text-sm text-on-surface-variant">This needs the database update 20270103120000_background_jobs.sql. Ask Lovable to apply it.</p>;
  if (!s) return null;
  const set = (p: Partial<State["settings"]>) => setS({ ...s, settings: { ...s.settings, ...p } });
  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    try { await saveAdminBackground(s.settings); toast.success("Saved"); await load(); } catch (err) { toast.error((err as Error).message || "That did not save"); }
  };
  const pick = async () => {
    setBusy(true);
    try { const r = await pickBackgroundModels(); toast.success(r.kept.length ? `${r.kept.length} free models are ready` : "No free model was found", { description: r.notes.join(". ") }); await load(); }
    catch (err) { toast.error((err as Error).message); } finally { setBusy(false); }
  };
  const quiet = s.settings.enabled && (!s.settings.ticked_at || Date.now() - Date.parse(s.settings.ticked_at) > 20 * 60_000);

  return (
    <div className="grid gap-10 lg:grid-cols-[1fr_22rem]">
      <section>
        <h2 className="font-headline text-lg font-bold">Background jobs</h2>
        <p className="text-sm text-on-surface-variant">Everything BookWorm does by itself. Nobody else sees this page, and it never shows what a job read or whose it was.</p>
        {quiet && <p role="alert" className="mt-3 text-sm text-destructive">The five-minute heartbeat has not been heard. Jobs still run when people use the app, but waiting ones are not tried again. See docs/background-jobs/README.md.</p>}
        <ul className="mt-2 divide-y divide-outline-variant/30">
          {BACKGROUND_JOBS.map((j) => <Job key={j.id} job={j} st={s.jobs[j.id]} s={s} />)}
        </ul>
      </section>
      <div className="space-y-8">
        <form onSubmit={save} className="space-y-5">
          <div className="flex items-center justify-between gap-4">
            <Label htmlFor="bg-on">Run them on free models, on my keys</Label>
            <Switch id="bg-on" checked={s.settings.enabled} onCheckedChange={(enabled) => set({ enabled })} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="bg-picker">Who chooses the free models each day</Label>
            <Input id="bg-picker" value={s.settings.picker_model} onChange={(e) => set({ picker_model: e.target.value })} placeholder="Empty: the smartest free one" className="font-mono" />
            <p className="text-xs text-on-surface-variant">An OpenRouter id. This one alone may cost money, once a day. The jobs themselves only ever use free models.</p>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5"><Label htmlFor="bg-each">Jobs per person per day</Label>
              <Input id="bg-each" type="number" min={1} max={5000} value={s.settings.per_person} onChange={(e) => set({ per_person: Number(e.target.value) })} /></div>
            <div className="space-y-1.5"><Label htmlFor="bg-all">Jobs per day, everyone</Label>
              <Input id="bg-all" type="number" min={1} max={50000} value={s.settings.per_day} onChange={(e) => set({ per_day: Number(e.target.value) })} /></div>
          </div>
          <Button type="submit">Save</Button>
        </form>
        <section>
          <div className="flex items-center justify-between gap-3">
            <h2 className="font-headline text-lg font-bold">Free models</h2>
            <Button size="sm" variant="outline" disabled={busy || !s.settings.enabled} onClick={() => void pick()}>{busy ? "Choosing…" : "Choose again"}</Button>
          </div>
          <p className="text-xs text-on-surface-variant">Asked from the top. The next one answers when one can't.</p>
          <ol className="mt-3 space-y-2 text-sm">
            {s.models.map((m) => {
              const rests = m.resting_until && Date.parse(m.resting_until) > Date.now();
              return (
                <li key={`${m.provider}:${m.model}`} className={rests ? "opacity-60" : ""}>
                  <p className="font-medium">{m.label || m.model}{m.vision ? " · sees pictures" : ""}</p>
                  <p className="text-xs text-on-surface-variant">{FROM[m.provider]}. {rests ? `Resting, back ${ago(m.resting_until)}. ${m.last_error ?? ""}` : `Last answered ${ago(m.last_ok_at)}.`}</p>
                </li>
              );
            })}
            {!s.models.length && <li className="text-on-surface-variant">None chosen yet.</li>}
          </ol>
        </section>
      </div>
    </div>
  );
};

export default AdminBackground;
