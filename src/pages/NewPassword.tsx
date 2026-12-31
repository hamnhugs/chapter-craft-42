import React, { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { supabase } from "@/integrations/supabase/client";

/** Where a "forgot password" link ends: signed in, one thing to do. */
const NewPassword: React.FC<{ onDone: () => void }> = ({ onDone }) => {
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setProblem(null);
    const { error } = await supabase.auth.updateUser({ password });
    setBusy(false);
    if (!error) { onDone(); return; }
    setProblem(error.code === "same_password" ? "That is your old password. Please choose a new one."
      : error.code === "weak_password" ? "That password is too easy to guess. Try a longer one."
      : "That did not save. Please try again.");
  };

  return (
    <main className="flex min-h-dvh items-center justify-center bg-background p-6">
      <form onSubmit={save} className="w-full max-w-sm space-y-5">
        <h1 className="font-headline text-3xl font-bold">Choose a new password</h1>
        <div className="space-y-1.5">
          <Label htmlFor="new-password">New password</Label>
          <Input id="new-password" type="password" autoComplete="new-password" minLength={6} required autoFocus value={password} onChange={(e) => setPassword(e.target.value)} aria-describedby="new-password-help" />
          <p id="new-password-help" className="text-sm text-on-surface-variant">At least 6 letters or numbers.</p>
        </div>
        {problem && <p role="alert" className="text-sm text-destructive">{problem}</p>}
        <div className="flex flex-wrap gap-3">
          <Button type="submit" size="lg" disabled={busy}>{busy ? "Saving…" : "Save and go on"}</Button>
          <Button type="button" size="lg" variant="ghost" onClick={onDone}>Keep the old one</Button>
        </div>
      </form>
    </main>
  );
};

export default NewPassword;
