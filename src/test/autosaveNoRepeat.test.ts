import { describe, it, expect, vi, afterEach } from "vitest";
import { readFileSync } from "fs";
import { askedNotToSave, askedToSave, savesAutomatically, standingSaveSignal } from "@/lib/saveIntent";
import { nothingLeftToSay, readsAsAnswer, withAnsweredNote, ALREADY_ANSWERED_NOTE } from "@/lib/replyOnce";
import { mergeReasoningDetails, toolCallExtras } from "@/lib/providers/sse";
import { geminiAdapter } from "@/lib/providers/geminiAdapter";
import { openrouterAdapter } from "@/lib/providers/openrouterAdapter";

// The first rule of the real saved prompt that was being overruled.
const POINTER2 = `1. AUTONOMOSOURCE POINTER INDEXING:
   - For every concept, rule, or fact discussed from an open book or document, automatically generate and save a structured Document Pointer (Book ID, Chapter Name, Page Range, Concept, and Key Fact).
   - DO NOT save raw text summaries or independent fact neurons. Save ONLY structured source pointers to maintain a zero-clutter memory graph.
   - Execute pointer generation automatically during study sessions without asking for manual user confirmation.`;
const QUESTION = "Which other superfoods does this book list as high in oxalate?";

describe("a standing instruction to save is honoured", () => {
  it("reads the real saved prompt as on", () => {
    expect(standingSaveSignal(POINTER2)).toBe("on");
    expect(savesAutomatically(POINTER2, [QUESTION])).toBe(true);
  });
  it("hears it said in chat, and the latest word wins", () => {
    expect(savesAutomatically("", ["From now on save notes automatically as we go.", QUESTION])).toBe(true);
    expect(savesAutomatically("", ["can you save notes automatically from now on?", QUESTION])).toBe(true);
    expect(savesAutomatically(POINTER2, ["stop saving notes automatically", QUESTION])).toBe(false);
    expect(savesAutomatically(POINTER2, ["Only save notes when I ask, never automatically.", QUESTION])).toBe(false);
  });
  it("without one, a plain question still saves nothing", () => {
    for (const p of ["", "Always answer in a friendly tone.", "Always cite the page. Keep replies short.", "Never save notes automatically."]) {
      expect(savesAutomatically(p, [QUESTION])).toBe(false);
    }
    expect(savesAutomatically("", ["why does the automatic note saving fail?", "do you save notes automatically?"])).toBe(false);
  });
  it("'don't save this' beats it for that message", () => {
    expect(askedNotToSave("don't save this, just tell me")).toBe(true);
    expect(askedNotToSave(QUESTION)).toBe(false);
  });
  it("making a notebook is asking to fill it", () => {
    expect(askedToSave('make a new notebook called Toxic Foods and list them in it')).toBe(true);
    expect(askedToSave("open my Life Extension notebook")).toBe(false);
  });
});

describe("one answer per reply", () => {
  const ANSWER = "The book names spinach, almonds, chard, beets and sweet potatoes as the worst offenders. Table 3.1 on page 23 lists typical servings, with raw spinach at the top with 450 mg.";
  const saved = [{ name: "create_memory_entry", ok: true }];
  it("tells an answer from narration", () => {
    expect(readsAsAnswer(ANSWER)).toBe(true);
    expect(readsAsAnswer("Let me look that up.")).toBe(false);
    expect(readsAsAnswer(`${ANSWER} Let me check the next chapter.`)).toBe(false);
    expect(readsAsAnswer(`${ANSWER} Here is the full list:`)).toBe(false);
  });
  it("ends the turn after an automatic save that worked", () => {
    expect(nothingLeftToSay({ answered: true, askedInMessage: false, calls: saved })).toBe(true);
  });
  it("keeps going when there is more to do or say", () => {
    expect(nothingLeftToSay({ answered: false, askedInMessage: false, calls: saved })).toBe(false);
    expect(nothingLeftToSay({ answered: true, askedInMessage: true, calls: saved })).toBe(false);
    expect(nothingLeftToSay({ answered: true, askedInMessage: false, calls: [{ name: "create_memory_entry", ok: false }] })).toBe(false);
    expect(nothingLeftToSay({ answered: true, askedInMessage: false, calls: [...saved, { name: "search_book_text", ok: true }] })).toBe(false);
    expect(nothingLeftToSay({ answered: true, askedInMessage: false, calls: [] })).toBe(false);
  });
  it("puts the note where a length cut can't reach it", () => {
    expect(JSON.stringify(withAnsweredNote({ ok: true, big: "x".repeat(30000) })).slice(0, 24000)).toContain(ALREADY_ANSWERED_NOTE);
  });
});

describe("reasoning rides back with the tool call", () => {
  afterEach(() => vi.unstubAllGlobals());
  const stream = (chunks: unknown[]) =>
    vi.stubGlobal("fetch", vi.fn(async () => new Response(chunks.map((c) => `data: ${JSON.stringify(c)}\n\n`).join("") + "data: [DONE]\n\n")));
  const collect = async (a: typeof geminiAdapter) => {
    const out: any[] = [];
    for await (const ev of a.streamChat({ model: "m", messages: [], apiKey: "k" })) out.push(ev);
    return out;
  };
  it("Gemini: keeps the thought signature whole", async () => {
    const extra_content = { google: { thought_signature: "sig==" } };
    stream([{ choices: [{ delta: { tool_calls: [{ index: 0, id: "c1", type: "function", extra_content, function: { name: "create_memory_entry", arguments: "{}" } }] } }] }]);
    expect((await collect(geminiAdapter)).find((e) => e.type === "tool_call_delta").extra).toEqual({ extra_content });
    expect(toolCallExtras({ index: 0, id: "a", type: "function", function: {} })).toBeUndefined();
  });
  it("OpenRouter: surfaces and rejoins reasoning_details in order", async () => {
    stream([
      { choices: [{ delta: { reasoning_details: [{ type: "reasoning.text", index: 0, text: "Look " }] } }] },
      { choices: [{ delta: { reasoning_details: [{ type: "reasoning.text", index: 0, text: "it up", signature: "s" }] } }] },
      { choices: [{ delta: { reasoning_details: [{ type: "reasoning.encrypted", index: 1, data: "zz" }] } }] },
    ]);
    const chunks = (await collect(openrouterAdapter)).filter((e) => e.type === "reasoning_details").flatMap((e) => e.details);
    expect(mergeReasoningDetails(chunks)).toEqual([
      { type: "reasoning.text", index: 0, text: "Look it up", signature: "s" },
      { type: "reasoning.encrypted", index: 1, data: "zz" },
    ]);
  });
  it("the chat loop sends both back, and ends a finished turn", () => {
    const ctx = readFileSync("src/context/ChatContext.tsx", "utf8");
    expect(ctx).toContain("reasoning_details: mergeReasoningDetails(reasoningDetails)");
    expect(ctx).toContain("...(t.extra || {})");
    expect(ctx).toMatch(/if \(!textCallNoted && nothingLeftToSay\(\{ answered, askedInMessage, calls: roundCalls \}\)\) break;/);
  });
});
