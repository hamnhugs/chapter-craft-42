import React, { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import {
  fetchAdminStarter, fetchContactMessages, markContactDone, saveAdminStarter, type AdminStarter, type ContactMessage,
} from "@/lib/adminApi";

const usd = (n: number) => `$${n.toFixed(2)}`;

/** Admin: what the free questions cost, and what people wrote. */
const AdminDoor: React.FC = () => {
  const [starter, setStarter] = useState<AdminStarter | null>(null);
  const [form, setForm] = useState({ enabled: true, questions: "", usd: "" });
  const [messages, setMessages] = useState<ContactMessage[] | null>(null);
  const [missing, setMissing] = useState(false);

  const load = useCallback(async () => {
    try {
      const [s, m] = await Promise.all([fetchAdminStarter(), fetchContactMessages()]);
      setStarter(s);
      if (s) setForm({ enabled: s.enabled, questions: String(s.questions_each), usd: String(s.usd_month) });
      setMessages(m);
      setMissing(false);
    } catch { setMissing(true); }
  }, []);
  useEffect(() => { void load(); }, [load]);

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await saveAdminStarter(form.enabled, Math.round(Number(form.questions)), Number(form.usd));
      toast.success("Saved");
      await load();
    } catch (err) { toast.error((err as Error).message || "That did not save"); }
  };
  const done = async (m: ContactMessage) => {
    try { await markContactDone(m.id, !m.done); await load(); } catch (err) { toast.error((err as Error).message || "That did not save"); }
  };

  if (missing) {
    return <p className="text-sm text-on-surface-variant">This needs the database update 20261231120000_front_door.sql. Ask Lovable to apply it.</p>;
  }
  return (
    <div className="grid gap-10 lg:grid-cols-[20rem_1fr]">
      <form onSubmit={save} className="space-y-4">
        <h2 className="font-headline text-lg font-bold">Free questions</h2>
        {starter && (
          <p className="text-sm text-on-surface-variant">
            This month: {usd(starter.spent_month)} of {usd(starter.usd_month)}, {starter.questions} questions from {starter.people} {starter.people === 1 ? "person" : "people"}.
          </p>
        )}
        <div className="flex items-center justify-between gap-4">
          <Label htmlFor="door-on">Offer them to new people</Label>
          <Switch id="door-on" checked={form.enabled} onCheckedChange={(enabled) => setForm((f) => ({ ...f, enabled }))} />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="door-n">Questions each</Label>
          <Input id="door-n" type="number" min={0} max={500} required value={form.questions} onChange={(e) => setForm((f) => ({ ...f, questions: e.target.value }))} />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="door-usd">Most to spend in a month, in dollars</Label>
          <Input id="door-usd" type="number" min={0} max={1000} step="0.5" required value={form.usd} onChange={(e) => setForm((f) => ({ ...f, usd: e.target.value }))} />
        </div>
        <Button type="submit">Save</Button>
      </form>
      <section>
        <h2 className="mb-4 font-headline text-lg font-bold">Messages</h2>
        {messages?.length === 0 && <p className="text-sm text-on-surface-variant">Nobody has written yet.</p>}
        <ul className="divide-y divide-outline-variant/30">
          {messages?.map((m) => (
            <li key={m.id} className={`space-y-2 py-4 ${m.done ? "opacity-60" : ""}`}>
              <div className="flex flex-wrap items-baseline justify-between gap-2 text-sm">
                <a className="break-all font-semibold underline" href={`mailto:${encodeURIComponent(m.email)}`}>{m.email}</a>
                <time className="text-xs text-on-surface-variant" dateTime={m.created_at}>{new Date(m.created_at).toLocaleString()}</time>
              </div>
              <p className="max-w-prose whitespace-pre-wrap break-words text-sm">{m.message}</p>
              <Button size="sm" variant="outline" onClick={() => void done(m)}>{m.done ? "Mark as open" : "Mark as answered"}</Button>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
};

export default AdminDoor;
