import React, { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useAuth } from "@/hooks/useAuth";
import { deleteMyAccount } from "@/lib/account";

const WORD = "delete";

/** Settings → Account → Delete account. */
const DeleteAccount: React.FC = () => {
  const { user } = useAuth();
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState("");
  const [step, setStep] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const ready = typed.trim().toLowerCase() === WORD;

  const go = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || !ready || step) return;
    setProblem(null);
    try {
      await deleteMyAccount(user.id, setStep);
      window.location.replace(window.location.pathname);
    } catch (err) {
      setProblem((err as Error).message);
      setStep(null);
    }
  };

  return (
    <>
      <Button size="sm" variant="outline" className="text-destructive" onClick={() => { setTyped(""); setProblem(null); setOpen(true); }}>Delete</Button>
      <Dialog open={open} onOpenChange={(o) => { if (!step) setOpen(o); }}>
        <DialogContent className="max-w-md">
          <form onSubmit={go} className="space-y-4">
            <DialogHeader>
              <DialogTitle>Delete your account?</DialogTitle>
              <DialogDescription>
                Your books, files, notes, notebooks, chats and settings go with it. This can't be undone.
              </DialogDescription>
            </DialogHeader>
            <div className="space-y-1.5">
              <Label htmlFor="delete-word">Type {WORD} to go on</Label>
              <Input id="delete-word" value={typed} onChange={(e) => setTyped(e.target.value)} autoComplete="off" autoCapitalize="none" disabled={!!step} />
            </div>
            <p role="status" className="min-h-5 text-sm">{step ?? (problem && <span className="text-destructive">{problem}</span>)}</p>
            <DialogFooter className="gap-2">
              <Button type="button" variant="outline" disabled={!!step} onClick={() => setOpen(false)}>Keep my account</Button>
              <Button type="submit" variant="destructive" disabled={!ready || !!step}>Delete everything</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
};

export default DeleteAccount;
