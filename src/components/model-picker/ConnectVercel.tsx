import React, { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { nativeInfo } from "@/lib/nativeShell";
import { checkVercel, looksLikeVercelKey, openVercel, VERCEL_KEY_URL } from "@/lib/vercelAccount";
import "@/styles/model-connect.css";

/** Vercel has no sign-in that hands an app a key, so this is the shortest way
 *  round: open the page that makes one, copy, and one tap pastes and checks. */
const ConnectVercel: React.FC<{
  pendingName?: string | null;
  /** Saves it; false when that failed (the saver says why). */
  onKey: (key: string, balance: number | null) => Promise<boolean>;
  onCancel?: () => void;
}> = ({ pendingName = null, onKey, onCancel }) => {
  const [entry, setEntry] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const live = useRef(true);
  useEffect(() => { live.current = true; return () => { live.current = false; }; }, []);

  const submit = async (raw: string) => {
    const key = raw.trim();
    setError(null);
    if (!looksLikeVercelKey(key)) { setError('That isn\'t a Vercel key. It starts with "vck_".'); return; }
    setBusy(true);
    const c = await checkVercel(key);
    // No card yet is still a real key: save it, and Chat says what is missing.
    if (c.ok === true || c.why === "card") await onKey(key, c.ok === true ? c.balance : null);
    else if (live.current) {
      setError(c.why === "key" ? "Vercel didn't accept that key. Copy all of it, or make a new one."
        : c.why === "offline" ? "Couldn't reach Vercel. Are you online?" : `Vercel returned an error (${c.status}). Try again in a moment.`);
    }
    if (live.current) setBusy(false);
  };

  const paste = async () => {
    try {
      const text = await navigator.clipboard.readText();
      setEntry(text.trim());
      await submit(text);
    } catch { setError("Your browser won't let the app read what you copied. Paste it in the box."); }
  };

  return (
    <div className="mp-connect">
      <h3 className="mp-connect-title">Connect Vercel</h3>
      <p className="mp-body">
        Hundreds of models, and you can add money from $1. Vercel adds nothing to the models' own prices, and neither does Bookworm.
        {pendingName && <> <strong>{pendingName}</strong> starts answering as soon as you're connected.</>}
      </p>
      <ol className="mp-steps">
        <li>Open Vercel and sign in. An account is free.</li>
        <li>Press <b>Create key</b>, then copy it. Vercel shows it once.</li>
        <li>Come back here and paste it.</li>
      </ol>
      <Button className="mp-cta" onClick={() => { if (!openVercel(VERCEL_KEY_URL)) setError("Your browser blocked the window. Allow pop-ups for this site."); }}>Open Vercel</Button>
      <form className="mp-paste" onSubmit={(e) => { e.preventDefault(); void submit(entry); }}>
        <label htmlFor="mp-vercel-key">Your Vercel key</label>
        <div>
          <input id="mp-vercel-key" type="password" className="mp-input" placeholder="vck_…" value={entry} onChange={(e) => setEntry(e.target.value)} autoComplete="off" spellCheck={false} />
          {entry.trim()
            ? <Button type="submit" variant="outline" disabled={busy}>{busy ? "Checking…" : "Use it"}</Button>
            : <Button type="button" variant="outline" disabled={busy} onClick={() => void paste()}>Paste it</Button>}
        </div>
      </form>
      {error && <p role="alert" className="mp-error">{error}</p>}
      {!nativeInfo().store && (
        <p className="mp-fine">
          With a card on file, Vercel gives $5 of free credit a month for some models. That stops for good the first time you add money, so use it up first.
        </p>
      )}
      {onCancel && <button type="button" className="mp-link" onClick={onCancel}>Back to the models</button>}
    </div>
  );
};

export default ConnectVercel;
