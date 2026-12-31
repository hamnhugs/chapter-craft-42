import React, { useCallback, useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import {
  listenForConnect, looksLikeOpenRouterKey, openConnectWindow, prepareConnect, redeemConnectCode,
  testOpenRouterKey, type PreparedConnect,
} from "@/lib/openrouterAuth";
import { SETUP } from "@/lib/setupCopy";
import "@/styles/model-connect.css";

const LIMITS = [5, 10, 25, 0] as const;

/** OpenRouter sign-in, inside the picker. The page never navigates: sign-in
 *  happens in a small window on top and the key comes back here. */
const ConnectOpenRouter: React.FC<{
  /** The model waiting on this, if one was tapped. */
  pendingName?: string | null;
  onKey: (key: string) => void;
  onCancel?: () => void;
  /** The walkthrough's version: one big button, and the sign-in in three short
   *  steps. The spending limit is still suggested, and still theirs to change
   *  on OpenRouter's own screen. */
  simple?: boolean;
}> = ({ pendingName = null, onKey, onCancel, simple }) => {
  const [limit, setLimit] = useState<number>(10);
  const [ready, setReady] = useState<PreparedConnect | null>(null);
  const [phase, setPhase] = useState<"start" | "waiting" | "finishing">("start");
  const [entry, setEntry] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [byHand, setByHand] = useState(false);
  const onKeyRef = useRef(onKey);
  onKeyRef.current = onKey;

  // Ready before the tap, or the browser calls the window a pop-up and blocks it.
  useEffect(() => {
    let on = true;
    setReady(null);
    prepareConnect(limit || undefined).then((p) => { if (on) setReady(p); })
      .catch(() => { if (on) { setByHand(true); setError("This browser can't start the sign-in. Paste a key instead."); } });
    return () => { on = false; };
  }, [limit]);

  const redeem = useCallback(async (code: string) => {
    setPhase("finishing");
    setError(null);
    try { onKeyRef.current(await redeemConnectCode(code)); }
    catch (e) { setPhase("waiting"); setError(e instanceof Error ? e.message : "Connecting failed. Try again."); }
  }, []);

  useEffect(() => listenForConnect((code) => { void redeem(code); }), [redeem]);

  const start = () => {
    if (!ready) return;
    setError(null);
    if (openConnectWindow(ready.url)) setPhase("waiting");
    else setError("Your browser blocked the window. Allow pop-ups for this site, or paste a key below.");
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const v = entry.trim();
    if (!v) return;
    if (!looksLikeOpenRouterKey(v)) {
      if (phase === "waiting") { await redeem(v); return; }
      setError('An OpenRouter key starts with "sk-or-".');
      return;
    }
    setPhase("finishing");
    const r = await testOpenRouterKey(v);
    if (r.ok) onKeyRef.current(v);
    else { setPhase("start"); setError(r.error || "That key didn't work."); }
  };

  const busy = phase === "finishing";
  return (
    <div className="mp-connect" data-simple={simple || undefined}>
      {!simple && <h3 className="mp-connect-title">Connect OpenRouter</h3>}
      {!simple && <p className="mp-body">
        One account for hundreds of models. You pay OpenRouter its own price for what you use; Bookworm adds nothing.
        {pendingName && <> <strong>{pendingName}</strong> starts answering as soon as you're connected.</>}
      </p>}

      {phase === "start" && simple && <Button onClick={start} disabled={!ready} className="mp-cta">{SETUP.connect.go}</Button>}
      {phase === "start" && !simple && (
        <>
          <fieldset className="mp-limits">
            <legend>Spending limit to suggest</legend>
            {LIMITS.map((l) => (
              <label key={l} className="mp-toggle" data-on={limit === l || undefined}>
                <input type="radio" name="mp-limit" className="sr-only" checked={limit === l} onChange={() => setLimit(l)} />
                {l ? `$${l}` : "No limit"}
              </label>
            ))}
          </fieldset>
          <p className="mp-fine">You can change it on OpenRouter's screen before you agree.</p>
          <Button onClick={start} disabled={!ready} className="mp-cta">Connect OpenRouter</Button>
          <p className="mp-fine">Opens a small sign-in window. Your chat stays open behind it.</p>
        </>
      )}

      {phase === "waiting" && simple && (
        <div role="status" className="su-waitbox">
          <p><b>{SETUP.connect.waitTitle}</b></p>
          <ol className="su-wait">{SETUP.connect.waitSteps.map((x) => <li key={x}>{x}</li>)}</ol>
        </div>
      )}
      {(phase === "finishing" || (phase === "waiting" && !simple)) && (
        <div role="status" className="mp-waiting">
          <span className="mp-waiting-mark" aria-hidden />
          <span>{busy ? "Finishing up…" : "Sign in and press Authorize in the small window. This page updates by itself."}</span>
        </div>
      )}
      {phase === "waiting" && (
        <button type="button" className="mp-link" onClick={start}>{simple ? SETUP.connect.again : "Open the window again"}</button>
      )}

      {error && <p role="alert" className="mp-error">{error}</p>}

      {phase === "waiting" || byHand ? (
        <form onSubmit={submit} className="mp-paste">
          <label htmlFor="mp-code">{phase === "waiting" ? "Were you given a code? Paste it here" : "Paste your OpenRouter key"}</label>
          <div>
            <input id="mp-code" value={entry} onChange={(e) => setEntry(e.target.value)} autoComplete="off" spellCheck={false}
              type={phase === "waiting" ? "text" : "password"} className="mp-input" placeholder={phase === "waiting" ? "" : "sk-or-…"} />
            <Button type="submit" variant="outline" disabled={busy || !entry.trim()}>Use it</Button>
          </div>
        </form>
      ) : phase === "start" && !simple ? (
        <button type="button" className="mp-link" onClick={() => setByHand(true)}>I already have a key</button>
      ) : null}

      {onCancel && <button type="button" className="mp-link" onClick={onCancel}>Back to the models</button>}
    </div>
  );
};

export default ConnectOpenRouter;
