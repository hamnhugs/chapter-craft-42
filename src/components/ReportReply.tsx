import React, { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useAuth } from "@/hooks/useAuth";
import { sendReplyReport } from "@/lib/replyReport";

/** "Report" on one of Chat's replies. Google Play asks every app with an AI in
 *  it for this (docs/play-store/README.md); it is there in every version. */
const ReportReply: React.FC<{ reply: string | null; model: string; onClose: () => void }> = ({ reply, model, onClose }) => {
  const { user } = useAuth();
  const [why, setWhy] = useState("");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");
  const close = () => { if (!busy) { setWhy(""); setProblem(""); onClose(); } };

  const send = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reply || busy || !user?.email) return;
    setBusy(true);
    setProblem("");
    const wrong = await sendReplyReport({ email: user.email, reply, why, model });
    setBusy(false);
    if (wrong) { setProblem(wrong); return; }
    setWhy("");
    onClose();
    toast.success("Reported. Thank you.");
  };

  return (
    <Dialog open={reply !== null} onOpenChange={(o) => { if (!o) close(); }}>
      <DialogContent className="max-w-md">
        <form onSubmit={send} className="space-y-4">
          <DialogHeader>
            <DialogTitle>Report this reply?</DialogTitle>
            <DialogDescription>The reply and your email go to the people who run Bookworm. The rest of the chat stays private.</DialogDescription>
          </DialogHeader>
          <blockquote className="line-clamp-3 border-l-2 border-outline-variant pl-3 text-sm text-on-surface-variant">{reply}</blockquote>
          <div className="space-y-1.5">
            <Label htmlFor="report-why">What is wrong with it? (optional)</Label>
            <Textarea id="report-why" value={why} onChange={(e) => setWhy(e.target.value)} maxLength={1000} rows={3} disabled={busy} />
          </div>
          <p role="status" className="min-h-5 text-sm text-destructive">{problem}</p>
          <DialogFooter className="gap-2">
            <Button type="button" variant="outline" disabled={busy} onClick={close}>Cancel</Button>
            <Button type="submit" disabled={busy}>{busy ? "Sending…" : "Send report"}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
};

export default ReportReply;
