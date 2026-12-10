import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { checkCovered, parseCoveredCode, setCoveredLink, useCoveredSite } from "@/lib/coveredLink";

/** Settings → Account: link Covered (Chat gets the `covered` tool), check the
 *  link still works, or remove it. */
export default function CoveredLinkRow() {
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const site = useCoveredSite();

  // The code is tried before it is kept: a link that does not answer is not stored.
  const link = async () => {
    const parsed = parseCoveredCode(code);
    if (parsed.ok === false) {
      toast.error(parsed.why);
      return;
    }
    setBusy(true);
    const err = await checkCovered(parsed.link);
    setBusy(false);
    if (err) {
      toast.error(err);
      return;
    }
    setCoveredLink(parsed.link);
    setCode("");
    toast.success("Linked. Chat can read your Covered wall and change it.");
  };

  const check = async () => {
    setBusy(true);
    const err = await checkCovered();
    setBusy(false);
    if (err) toast.error(err);
    else toast.success("Covered answered. The link works.");
  };

  if (site) {
    return (
      <div className="flex flex-wrap items-center gap-3">
        <div className="min-w-0 flex-1 text-sm">
          <span className="font-medium">Linked</span>{" "}
          <span className="text-muted-foreground break-all">· {site.replace(/^https?:\/\//, "")}</span>
        </div>
        <Button size="sm" variant="outline" onClick={() => void check()} disabled={busy}>
          Check
        </Button>
        <Button size="sm" variant="outline" onClick={() => setCoveredLink(null)}>
          Unlink
        </Button>
        <p className="basis-full text-xs text-muted-foreground">
          Linked on this device only. Chat can look at and change this wall: ask what you pay a month or what is due before payday, or tell it about a new subscription, one you cancelled, or something you bought. It does what you ask straight away and tells you after. To let it look only, turn off “Change your Covered wall” in AI permissions.
        </p>
      </div>
    );
  }
  return (
    <div className="flex flex-wrap items-center gap-2">
      <Input
        value={code}
        onChange={(e) => setCode(e.target.value)}
        placeholder="Paste the link code (https://…/settings#join=cv_…)"
        className="min-w-0 flex-1"
        aria-label="Covered link code"
      />
      <Button size="sm" onClick={() => void link()} disabled={!code.trim() || busy}>
        Link
      </Button>
      <p className="basis-full text-xs text-muted-foreground">
        The code is in Covered, under Settings → Sharing. Anyone holding it can read and change the wall, so it is kept on this device only.
      </p>
    </div>
  );
}
