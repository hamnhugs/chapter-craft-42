// "Save and approve automatically": what the assistant writes in the Tool and
// Program Foundry is approved the moment it is saved, for someone who switched
// that on. Only a tap switches it on: no tool can (chat has no verb that writes
// chat_tool_permissions). The database still pins the exact code either way.

/** Kept with the other Foundry switches in chat_tool_permissions. Off unless true. */
export const AUTO_APPROVE = "auto_approve_foundry";

export const autoApproveOn = (perms: Record<string, boolean> | null | undefined): boolean => perms?.[AUTO_APPROVE] === true;

interface Forged {
  manifest: { network: string; secrets: string[]; persist?: boolean };
  version: number;
  verdict: string | null;
  fingerprint: string | null;
}

/** Why this one is still the person's to approve, or null to go ahead. */
export function stillAsks(p: Forged): string | null {
  if (!p.fingerprint) return "its code could not be pinned";
  if (p.verdict === "failed") return "it failed its own checks";
  if (p.manifest.secrets.length > 0 && p.manifest.network !== "none") return "it has both a secret and internet access, so it could send the secret out";
  if (p.manifest.persist === true && p.version > 1) return "it keeps data between runs, and whether the new version starts empty is the user's choice";
  return null;
}
