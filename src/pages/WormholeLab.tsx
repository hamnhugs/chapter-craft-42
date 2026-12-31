import React, { useEffect, useMemo, useState } from "react";
import { jsPDF } from "jspdf";
import Index from "./Index";
import { AppContext, useApp } from "@/context/AppContext";
import type { BookDocument } from "@/types/library";
import { setTextLoader, syncLibrary } from "@/lib/wormholes/engine";
import { setWormholeModel } from "@/components/wormholes/useWormholes";
import { BLIND_PROMPT, CLAIMS_PROMPT, MATCH_PROMPT, type Complete } from "@/lib/wormholes/dig";

/** Dev only: `#/arena-lab?wormholes` (docs/wormholes/README.md). The books,
 *  the on-device model, the index, the search and every check are the real
 *  ones; only the background model is stood in for. */

interface LabBook { title: string; author: string; chapters: string[] }
const WORDS_A_PAGE = 260;

/** A real PDF with real text, and the page each chapter starts on. */
function makePdf(b: LabBook) {
  const doc = new jsPDF({ unit: "pt", format: [432, 648] });
  const starts: Array<[number, number]> = [];
  let page = 0;
  b.chapters.forEach((text, c) => {
    const words = text.split(" ");
    const first = page + 1;
    for (let i = 0; i < words.length; i += WORDS_A_PAGE) {
      if (page > 0) doc.addPage();
      page++;
      doc.setFont("times", "bold").setFontSize(i ? 9 : 17);
      doc.text(i ? b.title : `${b.title}, part ${c + 1}`, 54, 56);
      doc.setFont("times", "normal").setFontSize(12.5);
      const clean = words.slice(i, i + WORDS_A_PAGE).join(" ").replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/[—–]/g, "-");
      doc.text(doc.splitTextToSize(clean, 324), 54, 88, { lineHeightFactor: 1.45 });
    }
    starts.push([first, page]);
  });
  return { url: URL.createObjectURL(doc.output("blob")), pages: page, starts };
}

/** Set answers for the page with Epictetus's line on it; nothing for others. */
const scripted: Complete = async (system, user) => {
  await new Promise((r) => setTimeout(r, 500));
  const has = (re: RegExp) => re.exec(user)?.[0] ?? "";
  if (system === CLAIMS_PROMPT) {
    const quote = has(/Men are disturbed not by things, but by the views which they take of things/);
    return JSON.stringify({ claims: quote ? [{ quote, claim: "What upsets people is not events but their opinions about events.", opposite: "Some things are bad in themselves and would hurt anyone, whatever they think." }] : [] });
  }
  if (system === MATCH_PROMPT) {
    const parts = user.split(/<passage n="\d+">/).slice(1);
    const n = parts.findIndex((p) => /influenced by things/.test(p));
    const there = /It is not what things are objectively[^.]*\./.exec(parts[n] ?? "")?.[0];
    return JSON.stringify({ matches: there ? [{ claim: 1, passage: n + 1, question: "Is it our view of things, not the things, that upsets us?", reverse: "Is it the things themselves that upset us?", there }] : [] });
  }
  if (system === BLIND_PROMPT) {
    const items = user.split(/ITEM \d+/).slice(1);
    return JSON.stringify({ answers: items.map((t, i) => ({ item: i + 1, answer: /Is it the things themselves/.test(t) ? "no" : "yes", words: /(Men are disturbed not by things, but by the views|Men are not influenced by things, but by their thoughts)/.exec(t)?.[0] ?? "" })) });
  }
  return "{}";
};

const ollama: Complete = async (system, user, max, signal) => {
  const r = await fetch("http://127.0.0.1:11434/v1/chat/completions", {
    method: "POST", signal,
    body: JSON.stringify({ model: "qwen3:4b-instruct-2507-q8_0", temperature: 0.2, max_tokens: max, messages: [{ role: "system", content: system }, { role: "user", content: user }] }),
  });
  return (await r.json()).choices?.[0]?.message?.content ?? "";
};

const WormholeLab: React.FC<{ live: boolean }> = ({ live }) => {
  const real = useApp();
  const [books, setBooks] = useState<BookDocument[]>([]);
  const [activeId, setActiveId] = useState("wh-0");
  const [tab, setTab] = useState<typeof real.activeTab>("viewer");

  useEffect(() => {
    setWormholeModel(live ? ollama : scripted);
    let on = true;
    void fetch("/docs/wormholes/lab-books.json").then((r) => r.json()).then((list: LabBook[]) => {
      if (!on) return;
      const texts = new Map<string, string>();
      const made = list.map((b, i): BookDocument => {
        const pdf = makePdf(b);
        return {
          id: `wh-${i}`, title: b.title, fileName: `wh-${i}.pdf`, fileData: pdf.url, pageCount: pdf.pages, addedAt: 1000 - i, folderIds: [],
          chapters: b.chapters.map((t, c) => {
            texts.set(`wh-${i}-${c}`, t);
            return { id: `wh-${i}-${c}`, name: `Part ${c + 1}`, startPage: pdf.starts[c][0], endPage: pdf.starts[c][1], textContent: "" };
          }),
        };
      });
      setTextLoader(async (_uid, ids) => new Map(ids.map((id) => [id, texts.get(id) ?? ""])));
      setBooks(made);
      syncLibrary("lab", made, "wh-0");
    });
    return () => { on = false; setWormholeModel(null); setTextLoader(null); };
  }, [live]);

  const value = useMemo(() => ({
    ...real,
    books, booksLoading: false,
    activeBookId: activeId,
    getActiveBook: () => books.find((b) => b.id === activeId),
    getActiveBookId: () => activeId,
    setActiveBook: (id: string | null) => { if (id) setActiveId(id); },
    loadBookFile: async (id: string) => books.find((b) => b.id === id)?.fileData ?? "",
    activeTab: tab,
    setActiveTab: setTab,
  }), [real, books, activeId, tab]);
  if (books.length === 0) return null;
  return <AppContext.Provider value={value as typeof real}><Index /></AppContext.Provider>;
};

export default WormholeLab;
