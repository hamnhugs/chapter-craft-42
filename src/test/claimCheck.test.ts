import { describe, it, expect } from "vitest";
import { acceptsForcedTool, findSaveClaims, honestLine, settleReply, toolForClaim, unbackedClaims, withoutClaims, type ClaimContext } from "@/lib/claimCheck";

const ctx = (o: Partial<ClaimContext> = {}): ClaimContext => ({
  userText: "write an outline of chapter 3 and put it in my workspace",
  events: [], autoFiled: false, hasOlderFiles: false, ...o,
});
const places = (reply: string, o: Partial<ClaimContext> = {}) => unbackedClaims(reply, ctx(o)).map((c) => c.place);

describe("a save that never happened is caught", () => {
  it.each([
    "I've saved the outline to your Workspace.",
    "I’ve gone ahead and placed it in your workspace!",
    "I just added the chapter 3 outline to the Workspace for you.",
    "Done! It's been saved to your Workspace.",
    "The outline has been added to your workspace.",
    "Saved to your Workspace.",
    "✅ **Saved to your Workspace:** Chapter 3 outline",
    "- Added the outline to your Workspace",
    "It's now in your Workspace.",
    "You'll find it in your Workspace.",
    "I'll save this to your Workspace now.",
    "Saving it to your Workspace…",
    "I've saved it for you.",
    "Done!",
  ])("%s", (reply) => expect([...new Set(places(reply))]).toEqual(["workspace"]));

  it("catches a claim after a failed save, a hidden refusal, or only a note", () => {
    const reply = "I've saved it to your Workspace.";
    expect(places(reply, { events: [{ name: "save_file", ok: false }] })).toEqual(["workspace"]);
    expect(places(reply, { events: [{ name: "create_memory_entry", ok: true }] })).toEqual(["workspace"]);
    expect(places("I've added that to your notebook.", { events: [{ name: "create_memory_entry", ok: false, hidden: true }] })).toEqual(["notes"]);
  });
  it("tells two places apart", () => {
    expect(places("I've saved it to your Workspace and your Biology notebook.", { events: [{ name: "save_file", ok: true }] })).toEqual(["notes"]);
  });
  it("looking in the Workspace does not back up 'I saved it'", () => {
    const events = [{ name: "list_workspace_items", ok: true }];
    expect(places("I've saved it to your Workspace.", { events })).toEqual(["workspace"]);
    expect(places("It's in your Workspace.", { events })).toEqual([]);
  });
});

describe("true or harmless sentences are left alone", () => {
  it.each([
    "Want me to save this to your Workspace?",
    "I can save this to your Workspace if you like.",
    "I'll save it to your Workspace once you confirm the title.",
    "I couldn't save that to your Workspace.",
    "It was not saved to your Workspace.",
    "Files you make are kept in the Workspace, and you can pin them.",
    "Every file is saved to the Workspace under a notebook.",
    "The file you saved to your Workspace covers chapters 1 to 3.",
    "Let me know when it's saved to your Workspace.",
    "He writes: \"I've saved it to your Workspace.\"",
    "> I've saved it to your Workspace.",
    "```\nI've saved it to your Workspace.\n```",
    "The hero saved the village.",
    "Your notes say the author disagrees.",
    "The passage you saved to your notebook is on page 12.",
  ])("%s", (reply) => expect(places(reply)).toEqual([]));

  it("an ordinary question never trips it", () => {
    const userText = "what happens in chapter two?";
    expect(places("She is saved by her brother. Done. It's added to the list of losses.", { userText })).toEqual([]);
    expect(places("You can find it in the Workspace.", { userText: "where do my files go?" })).toEqual([]);
  });
  it("earlier saves are believed only when there are files", () => {
    const reply = "I saved that to your Workspace earlier.";
    expect(places(reply, { hasOlderFiles: true })).toEqual([]);
    expect(places(reply, { hasOlderFiles: false })).toEqual(["workspace"]);
  });
  it("real saves and code the app files itself are backed up", () => {
    const reply = "I've saved it to your Workspace.";
    expect(places(reply, { events: [{ name: "save_file", ok: true }] })).toEqual([]);
    expect(places(reply, { autoFiled: true })).toEqual([]);
    expect(places("I've added it to your notes.", { events: [{ name: "create_memory_entry", ok: true }] })).toEqual([]);
  });
});

describe("putting it right", () => {
  it("removes only the false sentence, and leaves the answer", () => {
    const reply = "Here are the three parts. I've saved them to your Workspace. Part one is short.\n\n- Added it to your Workspace\n- Point two";
    const out = withoutClaims(reply, findSaveClaims(reply, ctx()));
    expect(out).toBe("Here are the three parts. Part one is short.\n\n- Point two");
  });
  it("says what happened, once per place", () => {
    const filed = { itemId: "i", title: "Outline", itemKind: "text", created: true, notebookName: null };
    expect(settleReply("Answer.", [honestLine("workspace", { filed })])).toBe('Answer.\n\nDone, "Outline" is saved in your Workspace.');
    const no = honestLine("workspace", null);
    expect(settleReply("", [no, no])).toBe(no);
    // The correction must not read as a new claim, or it would be corrected again.
    expect(places(no)).toEqual([]);
    expect(places(honestLine("notes", null))).toEqual([]);
  });
  it("picks a tool the request carried, and none it may not use", () => {
    const all = new Set(["save_file", "create_artifact", "create_memory_entry"]);
    expect(toolForClaim("workspace", "save the outline", all, true)).toBe("save_file");
    expect(toolForClaim("workspace", "make a diagram", all, true)).toBe("create_artifact");
    expect(toolForClaim("workspace", "save it", new Set(), true)).toBeNull();
    expect(toolForClaim("notes", "what is DNA?", all, false)).toBeNull();
    expect(acceptsForcedTool("anthropic/claude-opus-5.6")).toBe(false);
    expect(acceptsForcedTool("google/gemini-3.7-flash")).toBe(true);
  });
});

describe("a phone program that was never made (seen from a small model, 2026-12-28)", () => {
  const asked = { userText: "make a program called Chill that searches youtube for lofi beats", programAsked: true };
  it.each([
    'The "Chill" program has been created successfully!',
    "I'll create a program called \"Chill\" that searches YouTube for lofi beats, waits 10 seconds, and takes a screenshot.",
    "The program is now on a card in your phone's app list.",
    "I've made it.",
    "Done!",
  ])("%s", (reply) => {
    expect(places(reply, asked)).toEqual(["program"]);
    expect(places(reply, { ...asked, events: [{ name: "phone_program", ok: true }] })).toEqual([]);
    expect(places(reply, { ...asked, events: [{ name: "phone_program", ok: false }] })).toEqual(["program"]);
  });
  it("leaves questions, refusals and other talk alone", () => {
    for (const r of ["What should I call it?", "A program cannot send texts, so I left that out.", "Would you like me to create it?", "A program can wait, repeat and choose."]) expect(places(r, asked)).toEqual([]);
    expect(places("The program has been created.", { userText: "what is a program?" })).toEqual([]);
  });
  it("names the tool and the outcome", () => {
    expect(toolForClaim("program", "", new Set(["phone_program"]), false)).toBe("phone_program");
    expect(honestLine("program", null)).toMatch(/didn.t get made/);
  });
});
