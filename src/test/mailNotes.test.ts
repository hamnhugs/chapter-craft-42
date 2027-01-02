import vm from "node:vm";
import { describe, expect, it } from "vitest";
import { senderOf, titleOf, wordsOf } from "../../supabase/functions/_shared/mail-note";
import { addressesIn, gmailScript, looksLikeAddress, newCode, newKey } from "@/lib/mailNotes";

const CODE = "worm-ABCD2345";

describe("a mail's words", () => {
  it("finds the real address, not the name beside it", () => {
    expect(senderOf('"me@example.com" <x@evil.com>')).toBe("x@evil.com");
    expect(senderOf("Me@Example.com")).toBe("me@example.com");
    expect(senderOf("a@b.co, c@d.co")).toBeNull();
    expect(senderOf("")).toBeNull();
  });
  it("leaves the code out of the title", () => {
    expect(titleOf("Re: [WORM-abcd2345] Sleep idea", CODE)).toBe("Sleep idea");
    expect(titleOf("Sleep idea - worm-ABCD2345", CODE)).toBe("Sleep idea");
    expect(titleOf(CODE, CODE)).toBe("");
  });
  it("keeps what was typed: no signature, no quoted mail, nothing invisible", () => {
    expect(wordsOf("One.\r\n\r\n\r\n\r\nTwo\u202e.\n-- \nMe", CODE)).toBe("One.\n\nTwo.");
    expect(wordsOf("Mine.\n\nOn Fri, Jan 1, 2027 at 9:00 AM Someone <a@b.co> wrote:\n> old\n> older\n", CODE)).toBe("Mine.");
    expect(wordsOf("> a quote I typed\nand my thought", CODE)).toBe("> a quote I typed\nand my thought");
  });
});

describe("settings", () => {
  it("codes and keys", () => {
    expect(newCode()).toMatch(/^worm-[A-HJKMNP-Z2-9]{8}$/);
    expect(newKey()).toMatch(/^[0-9a-f]{64}$/);
    expect(addressesIn("A@b.co, c@d.co a@b.co")).toEqual(["a@b.co", "c@d.co"]);
    expect(looksLikeAddress("a@b")).toBe(false);
  });
});

describe("the script, run against a pretend Gmail", () => {
  const mail = (id: string, from: string, subject: string, o: { auth?: string; sent?: boolean } = {}) => ({
    getId: () => id, getFrom: () => from, getSubject: () => subject, getPlainBody: () => `body ${id}`,
    getHeader: (h: string) => (h === "Message-ID" ? `<${id}@x>` : h === "Authentication-Results" ? o.auth ?? "" : ""), sent: !!o.sent,
  });
  const run = (mails: ReturnType<typeof mail>[], reply = { status: 200, state: "saved" }) => {
    const posts: Record<string, unknown>[] = [], kept: Record<string, string> = {}, triggers: string[] = [];
    const ctx = vm.createContext({
      GmailApp: { search: (q: string) => {
        const id = /rfc822msgid:(\S+)@x/.exec(q)?.[1];
        return id ? mails.filter((m) => m.getId() === id && m.sent) : mails.map((m) => ({ getMessages: () => [m] }));
      } },
      PropertiesService: { getScriptProperties: () => ({ getProperty: (k: string) => kept[k] ?? null, setProperty: (k: string, v: string) => { kept[k] = v; }, getProperties: () => ({ ...kept }), deleteProperty: (k: string) => { delete kept[k]; } }) },
      UrlFetchApp: { fetch: (_u: string, o: { payload: string }) => { posts.push(JSON.parse(o.payload)); return { getResponseCode: () => reply.status, getContentText: () => JSON.stringify({ state: reply.state }) }; } },
      ScriptApp: { getProjectTriggers: () => [], newTrigger: (n: string) => ({ timeBased: () => ({ everyMinutes: (k: number) => ({ create: () => triggers.push(`${n} ${k}`) }) }) }) },
    });
    vm.runInContext(gmailScript({ url: "https://x/f", key: "k", code: CODE, senders: ["me@example.com"] }), ctx);
    return { posts, kept, triggers, start: () => vm.runInContext("start()", ctx), check: () => vm.runInContext("check()", ctx) };
  };
  it("sends only their own mail with the code, once", () => {
    const r = run([
      mail("a", "Me <me@example.com>", `${CODE} idea`, { sent: true }),
      mail("b", "x@evil.com", `${CODE} hi`, { auth: "mx.google.com; dmarc=pass" }),
      mail("c", "me@example.com", "no code", { sent: true }),
      mail("d", "me@example.com", `${CODE} phone`, { auth: "mx.google.com; spf=pass; dmarc=pass (p=NONE)" }),
      mail("e", "me@example.com", `${CODE} forged`, { auth: "mx.google.com; dmarc=fail" }),
      mail("f", "me@example.com", `${CODE} forged too`, { auth: "evil.com; dmarc=pass" }),
    ]);
    r.start();
    expect(r.triggers).toEqual(["check 5"]);
    expect(r.posts.map((p) => [p.id, p.proven])).toEqual([["a", true], ["d", true], ["e", false], ["f", false]]);
    r.check();
    expect(r.posts).toHaveLength(4);
  });
  it("keeps trying while BookWorm is away", () => {
    const r = run([mail("a", "me@example.com", CODE, { sent: true })], { status: 500, state: "error" });
    r.check(); r.check();
    expect(r.posts).toHaveLength(2);
  });
  it("nothing typed in settings can become code", () => {
    const s = gmailScript({ url: "u", key: "k", code: '"; evil(); "', senders: ["me@example.com"] });
    expect(s).toContain('var CODE = "\\"; evil(); \\"";');
  });
});
