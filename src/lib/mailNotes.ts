/**
 * Email to notes: the settings, and the script that goes into the person's
 * own Gmail. The script runs in their Google account every five minutes, so
 * BookWorm never holds a mailbox password and never sees any other mail.
 * docs/email-to-notes/README.md
 */
import { supabase } from "@/integrations/supabase/client";

export interface MailNotes {
  enabled: boolean;
  senders: string[];
  code: string;
  wikiId: string | null;
  linked: boolean;
  lastAt: string | null;
  lastState: string | null;
  saved: number;
}

const random = (n: number) => { const a = new Uint8Array(n); crypto.getRandomValues(a); return a; };

/** Easy to type on a phone: no 0/O, 1/I/L. */
export function newCode(): string {
  const abc = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
  return `worm-${[...random(8)].map((b) => abc[b % abc.length]).join("")}`;
}
export const newKey = (): string => [...random(32)].map((b) => b.toString(16).padStart(2, "0")).join("");

export const addressesIn = (text: string): string[] =>
  [...new Set(text.split(/[\s,;]+/).map((s) => s.trim().toLowerCase()).filter(Boolean))];
export const looksLikeAddress = (s: string): boolean => /^[^@\s<>",;]+@[^@\s<>",;]+\.[^@\s<>",;]+$/.test(s);

const read = (d: Record<string, unknown> | null): MailNotes => ({
  enabled: d?.enabled === true, senders: Array.isArray(d?.senders) ? (d.senders as string[]) : [], code: String(d?.code ?? ""),
  wikiId: (d?.wiki_id as string) ?? null, linked: d?.linked === true, lastAt: (d?.last_at as string) ?? null,
  lastState: (d?.last_state as string) ?? null, saved: Number(d?.saved ?? 0),
});

/** Null: the database does not have it yet. */
export async function loadMailNotes(): Promise<MailNotes | null> {
  const { data, error } = await supabase.rpc("mail_notes_get" as never);
  if (error) {
    if (error.code === "PGRST202" || error.code === "42883") return null;
    throw error;
  }
  return read(data as Record<string, unknown>);
}

export async function saveMailNotes(s: Pick<MailNotes, "enabled" | "senders" | "code" | "wikiId">, key?: string): Promise<MailNotes> {
  const { data, error } = await supabase.rpc("mail_notes_save" as never, {
    _enabled: s.enabled, _senders: s.senders, _code: s.code, _wiki_id: s.wikiId, _key: key ?? null,
  } as never);
  if (error) throw error;
  return read(data as Record<string, unknown>);
}

/** What the last mail came to, in words. */
export function lastMailLine(state: string | null): string {
  switch (state) {
    case "saved": return "The last mail was saved.";
    case "sender": return "The last mail came from an address that isn't on your list, so it was left alone.";
    case "unproven": return "Gmail couldn't confirm who really sent the last mail, so it was left alone.";
    case "code": return "The last mail didn't have your secret code, so it was left alone.";
    case "empty": return "The last mail was empty.";
    case "off": return "A mail came while this was off, so it was left alone.";
    case "limit": return "That was 100 notes in a day. More are taken tomorrow.";
    default: return "No mail yet.";
  }
}

/** The script they paste into their own Google account. Strings go in as JSON,
 *  so nothing typed in settings can end up as code. */
export function gmailScript(o: { url: string; key: string; code: string; senders: readonly string[] }): string {
  return `// BookWorm: email to notes.
// Every five minutes this looks for mail with your secret code in the subject,
// from your own address, and sends that one mail to BookWorm as a note.
// It reads nothing else, and it never deletes or sends mail.
// Keep this script to yourself: the key below belongs to your account.

var URL = ${JSON.stringify(o.url)};
var KEY = ${JSON.stringify(o.key)};
var CODE = ${JSON.stringify(o.code)};
var FROM = ${JSON.stringify([...o.senders])};

// Run this one once, and allow it. It then runs by itself.
function start() {
  stop();
  ScriptApp.newTrigger('check').timeBased().everyMinutes(5).create();
  check();
}

function stop() {
  ScriptApp.getProjectTriggers().forEach(function (t) { ScriptApp.deleteTrigger(t); });
}

function check() {
  var done = PropertiesService.getScriptProperties();
  var threads = GmailApp.search('subject:"' + CODE + '" newer_than:3d', 0, 20);
  threads.forEach(function (thread) {
    thread.getMessages().forEach(function (m) {
      var id = m.getId();
      if (done.getProperty(id)) return;
      var subject = m.getSubject();
      if (subject.toLowerCase().indexOf(CODE.toLowerCase()) < 0) return;
      var from = address(m.getFrom());
      if (FROM.indexOf(from) < 0) return;
      var r = UrlFetchApp.fetch(URL, {
        method: 'post', contentType: 'application/json', muteHttpExceptions: true,
        payload: JSON.stringify({ key: KEY, code: CODE, id: id, from: from, proven: proven(m), subject: subject, text: m.getPlainBody().slice(0, 60000) })
      });
      var state = '';
      try { state = JSON.parse(r.getContentText()).state; } catch (e) {}
      // Anything else (BookWorm was away) is tried again next time.
      if (r.getResponseCode() === 200 && state !== 'off' && state !== 'limit') done.setProperty(id, String(Date.now()));
    });
  });
  // Forget what is too old to be found again.
  var all = done.getProperties();
  Object.keys(all).forEach(function (k) { if (Date.now() - Number(all[k]) > 7 * 86400000) done.deleteProperty(k); });
}

function address(from) {
  var m = /<([^<>]*)>\\s*$/.exec(from);
  return (m ? m[1] : from).trim().toLowerCase();
}

// A "From" line can be forged. Gmail checks who really sent a mail, and a mail
// you sent from this account is in your Sent mail.
function proven(m) {
  var checked = m.getHeader('Authentication-Results');
  if (checked) return /^\\s*mx\\.google\\.com\\b/.test(checked) && /\\bdmarc=pass\\b/.test(checked);
  var id = m.getHeader('Message-ID');
  return !!id && GmailApp.search('in:sent rfc822msgid:' + id.replace(/[<>\\s]/g, ''), 0, 1).length > 0;
}
`;
}
