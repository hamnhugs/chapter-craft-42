import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NoteDate } from "@/components/NoteDate";
import { useApp } from "@/context/AppContext";
import { useAuth } from "@/hooks/useAuth";
import { addressesIn, gmailScript, lastMailLine, loadMailNotes, looksLikeAddress, newCode, newKey, saveMailNotes, type MailNotes } from "@/lib/mailNotes";
import { isSystemWiki } from "@/lib/wikisApi";

/** Settings → Account: email to notes. Who may write, the secret code, and
 *  the script for the person's own Gmail. */
export default function MailNotesRow() {
  const { user } = useAuth();
  const { wikis } = useApp();
  const [now, setNow] = useState<MailNotes | null | undefined>(undefined);
  const [from, setFrom] = useState("");
  const [code, setCode] = useState("");
  const [wikiId, setWikiId] = useState("");
  const [script, setScript] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let live = true;
    loadMailNotes().then((m) => {
      if (!live) return;
      setNow(m);
      setFrom(m?.senders.length ? m.senders.join(", ") : user?.email ?? "");
      setCode(m?.code || newCode());
      setWikiId(m?.wikiId ?? "");
    }).catch(() => { if (live) setNow(null); });
    return () => { live = false; };
  }, [user?.email]);

  if (now === undefined) return <p className="text-sm text-muted-foreground">Loading…</p>;
  if (now === null) return <p className="text-sm text-muted-foreground">Email to notes isn't ready yet. Its database update still has to be applied.</p>;

  const save = async (enabled: boolean, key?: string) => {
    const senders = addressesIn(from);
    const odd = senders.find((s) => !looksLikeAddress(s));
    if (enabled && !senders.length) { toast.error("Add the address you write from."); return false; }
    if (odd) { toast.error(`"${odd}" isn't an email address.`); return false; }
    if (enabled && code.trim().length < 8) { toast.error("The secret code needs 8 letters or more."); return false; }
    setBusy(true);
    try {
      setNow(await saveMailNotes({ enabled, senders, code: code.trim(), wikiId: wikiId || null }, key));
      return true;
    } catch (e) {
      toast.error((e as { message?: string })?.message || "That didn't save. Try again.");
      return false;
    } finally {
      setBusy(false);
    }
  };

  // A new key each time: an older copy of the script stops working.
  const make = async () => {
    const key = newKey();
    if (!(await save(true, key))) return;
    setScript(gmailScript({ url: `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/mail-note`, key, code: code.trim(), senders: addressesIn(from) }));
  };
  const copy = async () => {
    try { await navigator.clipboard.writeText(script); toast.success("Script copied."); }
    catch { toast.error("Couldn't copy. Select the text and copy it yourself."); }
  };
  const stale = now.linked && (code.trim() !== now.code || addressesIn(from).join() !== [...now.senders].join());

  return (
    <div className="space-y-4 text-sm">
      <p className="text-muted-foreground">
        Email yourself with a secret code in the subject, and it becomes a note. Only mail from your own address counts. It is kept as text: nothing in it is ever run.
      </p>
      <label className="block space-y-1">
        <span className="font-medium">Your email addresses</span>
        <Input value={from} onChange={(e) => setFrom(e.target.value)} autoCapitalize="off" autoCorrect="off" spellCheck={false} inputMode="email" placeholder="you@example.com, other@example.com" />
      </label>
      <div className="space-y-1">
        <label htmlFor="mail-note-code" className="font-medium">Secret code</label>
        <div className="flex gap-2">
          <Input id="mail-note-code" value={code} onChange={(e) => setCode(e.target.value)} autoCapitalize="off" autoCorrect="off" spellCheck={false} maxLength={60} />
          <Button size="sm" variant="outline" className="h-10 shrink-0" onClick={() => setCode(newCode())}>New code</Button>
        </div>
      </div>
      <label className="block space-y-1">
        <span className="font-medium">Save to</span>
        <select value={wikiId} onChange={(e) => setWikiId(e.target.value)} className="h-10 w-full rounded-md border border-input bg-background px-3">
          <option value="">A notebook called From email</option>
          {wikis.filter((w) => !isSystemWiki(w)).map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
        </select>
      </label>

      <div className="flex flex-wrap gap-2">
        <Button onClick={() => void make()} disabled={busy}>{now.linked ? "Make a new script" : "Make my script"}</Button>
        {now.linked && !stale && now.enabled && <Button variant="outline" disabled={busy} onClick={() => void save(true).then((ok) => { if (ok) toast.success("Saved."); })}>Save</Button>}
        {now.linked && <Button variant="outline" disabled={busy} onClick={() => void save(!now.enabled)}>{now.enabled ? "Turn off" : "Turn on"}</Button>}
      </div>
      {stale && !script && <p className="text-muted-foreground">The code and addresses are also in your script, so make a new one after changing them.</p>}

      {script && (
        <div className="space-y-3 rounded-lg border border-border p-3">
          <ol className="list-decimal space-y-1 pl-5">
            <li><Button size="sm" variant="outline" onClick={() => void copy()}>Copy the script</Button></li>
            <li>Open <a className="font-medium text-primary underline" href="https://script.google.com/create" target="_blank" rel="noreferrer">script.google.com</a> with your own Gmail account, delete what is there, and paste.</li>
            <li>Press Save, choose <b>start</b> at the top, press Run, and allow it. Google warns that it hasn't checked the script, because it is your own.</li>
            <li>Send yourself a mail with <b className="break-all">{code.trim()}</b> in the subject. It turns up here within five minutes.</li>
          </ol>
          <textarea readOnly value={script} aria-label="The script" onFocus={(e) => e.target.select()} className="h-32 w-full rounded-md border border-input bg-background p-2 font-mono text-xs" />
          <p className="text-muted-foreground">It is shown only this once, because it holds your key. To stop it, turn this off, or delete the script.</p>
        </div>
      )}

      {now.linked && (
        <p className="text-muted-foreground">
          {now.enabled ? "On." : "Off."} {now.saved} {now.saved === 1 ? "mail" : "mails"} saved. {lastMailLine(now.lastState)} {now.lastAt && <NoteDate at={now.lastAt} label="Last mail" />}
        </p>
      )}
    </div>
  );
}
