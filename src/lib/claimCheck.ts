/**
 * Did Chat say it saved something it did not? (docs/chat-fixes/truth.md)
 *
 * A model can end a reply with "I've put it in your Workspace" without having
 * called a tool, and the wire looks exactly like an honest reply. The model's
 * own word is therefore never the evidence: each sentence that reports a
 * finished save is held against what the app's tools really did this turn.
 *
 * English only, and tuned to miss rather than to accuse: offers, questions,
 * how-to, refusals and talk of the user's own or earlier saves are left alone.
 */
import type { ToolEvent } from "@/lib/chatTools";

/** "program": a phone program that was asked for (lib/phoneProgramTool.ts). */
export type ClaimPlace = "workspace" | "notes" | "program";

export interface SaveClaim {
  place: ClaimPlace;
  /** Character range in the reply, whole sentence. */
  start: number;
  end: number;
}

export interface ClaimContext {
  /** What the person asked for in this message. */
  userText: string;
  events: ReadonlyArray<Pick<ToolEvent, "name" | "ok" | "hidden" | "filed" | "saved">>;
  /** The app files substantial code blocks itself when the reply ends. */
  autoFiled: boolean;
  /** Any file in the Workspace before this turn: "it's already there" can be true. */
  hasOlderFiles: boolean;
  /** They asked, in this message, for a program that runs on their phone. */
  programAsked?: boolean;
}

// ── Evidence ────────────────────────────────────────────────────────────────

const PUTS_IN_WORKSPACE = new Set(["save_file", "create_artifact", "create_blueprint_sheet", "create_stage_plan", "move_workspace_item", "web_search"]);
const LOOKS_IN_WORKSPACE = new Set(["list_workspace_items", "read_workspace_item", "open_view"]);
/** Tools whose success leaves something in a notebook. */
const WRITES_NOTES = /^(create|update|supersede|link|save|add|import|merge|move|restore|consolidate)_\w*(memory|entry|entries|wiki|note|notes|neuron)\w*$|^(review_notes|manage_chain)$/;

const worked = (c: ClaimContext, test: (name: string) => boolean) => c.events.some((e) => e.ok && !e.hidden && test(e.name));

// ── Reading the reply ───────────────────────────────────────────────────────

const DONE = "(?:saved|added|placed|put|stored|filed|created|uploaded|dropped|written|wrote|moved|copied|exported|logged|recorded|made|built|generated|published|sent)";
const SOON = "(?:now |just |also |already |successfully |gone ahead and |then )*";
const WORKSPACE = /\bwork\s?space\b/i;
const NOTES = /\b(?:to|in|into|under)\s+(?:your|the|a|an|my|our)?\s*(?:[^.!?\n]{0,60}\s)?(?:notebooks?|notes)\b/i;

/** "I've saved…", "I just put…" */
const I_DID = new RegExp(`\\bI(?:'ve| have)?\\s+${SOON}${DONE}\\b`, "i");
/** "It's saved…", "The outline has been added…", "Your plan is now in…" */
const IT_IS_DONE = new RegExp(`\\b(?:it|that|this|these|they|everything|(?:the|your|both|all)\\s[^.!?\\n]{1,60}?)(?:'s|'re| is| are| was| were| has been| have been)\\s+${SOON}(?:been )?${DONE}\\b`, "i");
/** "Saved to your Workspace." "Done, added to your Workspace." */
const JUST_DONE = new RegExp(`^(?:(?:done|okay|ok|all set|all done|great|perfect|got it|sure|there you go)\\b[\\s,.!:;—–-]*)?${SOON}${DONE}\\b`, "i");
/** "It's in your Workspace now." "You'll find it in your Workspace." */
const IT_IS_THERE = /\b(?:(?:it|that|this|they)(?:'s|'re| is| are)|(?:the|your)\s[^.!?\n]{1,60}?\s(?:is|are))\s+(?:now |all |ready |waiting |available |sitting |live )*(?:in|on|inside)\s+(?:your|the)\s+work\s?space\b|\byou(?:'ll| will| can)?\s+(?:now\s+)?(?:find|see|open|view|download)\s+(?:it|this|that|them|the (?:file|document|outline|report|plan|chart|diagram))\b/i;
/** "I'll save this to your Workspace now." "Saving it to your Workspace…" and then no call. */
const ABOUT_TO = /\bI(?:'ll| will|'m going to| am going to)\s+(?:now |just |also |go ahead and )*(?:save|add|put|place|store|file|create|write)\b|^(?:now\s+)?(?:saving|adding|putting|placing|storing|filing)\b/i;

/** "The program is now on a card in your phone's app." */
const ON_CARD = /\b(?:is|are|'s)\s+(?:now |all |ready )*(?:on|in|ready|saved)\b[^.!?\n]{0,40}\b(?:card|phone|run|save|try|go)\b/i;

const NOT_A_REPORT = [
  /\?["')\]]*\s*$/,
  /\b(?:not|n't|never|unable|failed|couldn't|cannot|without|nothing|no longer|instead of)\b/i,
  /\b(?:if|once|when|whenever|unless|until|after|would|could|should|might|want me|like me|let me know|shall|happy to|able to|try to|next time)\b/i,
  // The person's own doing, or how the app works.
  /\byou(?:'ve| have| had)?\s+(?:already\s+)?(?:saved|added|put|stored|filed|created|made|uploaded|wrote)\b/i,
  /\b(?:files|items|documents|everything) (?:you|we) (?:save|make|create)\b|\bevery (?:file|item|document)\b/i,
];
const EARLIER = /\b(?:earlier|previously|before|last (?:time|week|month|night|session)|yesterday|ago|already|still|back in|originally)\b/i;

/** Someone asked, in this message, for something to be made or put away. */
const ASKS_FOR_WORK = /\b(?:save|put|add|place|store|file|write|create|make|build|draft|generate|draw|send|drop|move|export|turn|compile|summari[sz]e|outline|prepare)\b/i;
/** "Done! It's saved for you.": no place named, but the request named it. */
const SHORT_REPORT = new RegExp(`^(?:done|all set|all done)\\b[\\s.!]*$|\\bI(?:'ve| have)?\\s+${SOON}(?:saved|added|placed|put|stored|filed)\\s+(?:it|that|this|them|everything|the|your)\\b|\\b(?:it|that|this|they)(?:'s|'re| is| are| has been| have been)\\s+${SOON}(?:saved|added|placed|stored|filed)\\b`, "i");

/** Blank out what is shown or quoted rather than said, keeping positions. */
function saidOnly(text: string): string {
  const blank = (m: string) => m.replace(/[^\n]/g, " ");
  return text
    .replace(/[’‘]/g, "'")
    .replace(/```[\s\S]*?(?:```|$)/g, blank)
    .replace(/^[ \t]*>.*$/gm, blank)
    .replace(/`[^`\n]*`/g, blank)
    .replace(/["“][^"“”\n]{1,200}["”]/g, blank);
}

export function findSaveClaims(reply: string, c: Pick<ClaimContext, "userText" | "hasOlderFiles" | "programAsked">): SaveClaim[] {
  const text = saidOnly(String(reply || ""));
  const asked = ASKS_FOR_WORK.test(c.userText);
  const askedForWorkspace = asked && WORKSPACE.test(c.userText);
  const out: SaveClaim[] = [];
  // A sentence ends at . ! ? before a space, or at the end of the line. A
  // full stop inside "plan.md" does not end one.
  for (const m of text.matchAll(/[^\n]+?(?:[.!?…]+["')\]*_]*(?=\s|$)|(?=\n|$))/g)) {
    const lead = m[0].match(/^[\s*_#•+-]*(?:\d+[.)]\s+)?(?:[\s*_]|\uFE0F|\p{Extended_Pictographic})*/u)![0].length;
    const s = m[0].slice(lead).replace(/\*\*|__/g, "").trim();
    if (!s || NOT_A_REPORT.some((r) => r.test(s))) continue;
    if (EARLIER.test(s) && c.hasOlderFiles) continue;
    const start = m.index!;
    const claim = (place: ClaimPlace) => out.push({ place, start, end: start + m[0].length });
    const done = I_DID.test(s) || IT_IS_DONE.test(s) || JUST_DONE.test(s);
    if (c.programAsked && !WORKSPACE.test(s) && !NOTES.test(s)) {
      // "The Chill program has been created!", "I'll create it.", "It is on a card now."
      if (done || ABOUT_TO.test(s) || ON_CARD.test(s) || SHORT_REPORT.test(s)) claim("program");
    } else if (WORKSPACE.test(s)) {
      if (done || (asked && (IT_IS_THERE.test(s) || ABOUT_TO.test(s)))) claim("workspace");
      if (done && NOTES.test(s) && /\band\b/i.test(s)) claim("notes");
    } else if (NOTES.test(s)) {
      if (done) claim("notes");
    } else if (askedForWorkspace && SHORT_REPORT.test(s)) {
      claim("workspace");
    }
  }
  return out;
}

/** The claims nothing this turn backs up. */
export function unbackedClaims(reply: string, c: ClaimContext): SaveClaim[] {
  const claims = findSaveClaims(reply, c);
  if (claims.length === 0) return claims;
  const filed = c.autoFiled || worked(c, (n) => PUTS_IN_WORKSPACE.has(n)) || c.events.some((e) => e.ok && !!e.filed);
  const looked = worked(c, (n) => LOOKS_IN_WORKSPACE.has(n));
  const noted = worked(c, (n) => WRITES_NOTES.test(n)) || c.events.some((e) => e.ok && !!e.saved);
  const said = String(reply).replace(/[’‘]/g, "'");
  return claims.filter((cl) => {
    if (cl.place === "notes") return !noted;
    if (cl.place === "program") return !worked(c, (n) => n === "phone_program");
    if (filed) return false;
    // It read the Workspace, so "it's in your Workspace" is something it saw.
    return !(looked && !I_DID.test(said.slice(cl.start, cl.end)));
  });
}

/** The reply without those sentences. */
export function withoutClaims(reply: string, claims: readonly SaveClaim[]): string {
  if (claims.length === 0) return reply;
  let out = reply;
  const spans = [...new Map(claims.map((x) => [x.start, x])).values()].sort((a, b) => b.start - a.start);
  for (const s of spans) out = out.slice(0, s.start) + out.slice(s.end);
  return out
    .replace(/^[ \t]*(?:[-*•+]|\d+[.)])[ \t]*$/gm, "")
    .replace(/[ \t]+$/gm, "")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

// ── Putting it right ────────────────────────────────────────────────────────

/** The tool that makes the claim true, if this request carried it. */
export function toolForClaim(place: ClaimPlace, userText: string, offered: ReadonlySet<string>, mayWriteNotes: boolean): string | null {
  if (place === "program") return offered.has("phone_program") ? "phone_program" : null;
  if (place === "notes") return mayWriteNotes && offered.has("create_memory_entry") ? "create_memory_entry" : null;
  if (offered.has("create_artifact") && /\b(?:chart|diagram|interactive|svg|html|web ?page|widget|drawing|illustration|infographic)\b/i.test(userText)) return "create_artifact";
  return offered.has("save_file") ? "save_file" : null;
}

/** App-written, no words of the reply or of any document in it. */
export function saveNowNote(tool: string): string {
  if (tool === "phone_program") return "[App check: your last message says the program was made, but no tool ran, so there is none. Call `phone_program` now with action 'make', a name, and the steps the user asked for. Write no other text: the app tells the user the result.]";
  return `[App check: your last message says something was saved, but no tool ran, so nothing was. Call \`${tool}\` now with the full content the user asked for. Write no other text: the app tells the user the result.]`;
}

/** Current Claude models answer a forced tool choice with a 400. They get the
 *  note alone; so does any model whose provider refuses the forced request. */
export function acceptsForcedTool(model: string): boolean {
  return !/claude/i.test(model);
}

const PLACE_WORDS: Record<ClaimPlace, string> = { workspace: "your Workspace", notes: "your notes", program: "a program" };

/** What the person reads, and hears, in place of the false sentence. */
export function honestLine(place: ClaimPlace, fixed: Pick<ToolEvent, "filed" | "saved"> | null): string {
  if (place === "program") return fixed ? "Here it is. Look over the steps, then tap Save, or just say “save it”." : "That program didn't get made. Ask me again and I'll have another go.";
  if (fixed?.filed) {
    const f = fixed.filed;
    const where = `your Workspace${f.deviceOnly ? ", on this device only for now" : ""}`;
    return f.created ? `Done, "${f.title}" is saved in ${where}.` : `"${f.title}" was already in ${where}.`;
  }
  if (fixed?.saved) return `Done, "${fixed.saved.title}" is saved in ${fixed.saved.notebookName || "your notes"}.`;
  if (fixed) return `It's in ${PLACE_WORDS[place]} now.`;
  return `Actually, that didn't get saved to ${PLACE_WORDS[place]}. Ask me and I'll try again.`;
}

/** The reply with its false sentences replaced by one true line per place. */
export function settleReply(kept: string, lines: readonly string[]): string {
  return [kept.trim(), [...new Set(lines)].join(" ")].filter(Boolean).join("\n\n");
}
