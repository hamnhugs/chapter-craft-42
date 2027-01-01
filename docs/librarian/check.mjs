// The automatic librarian in the real signed-in app: made-up books, tables
// that remember, and a model that is a few lines of script. About a minute.
//   npx vite build --outDir <dir> && DIST=<dir> OUT=<shots> node docs/librarian/check.mjs
import fs from "node:fs";
import path from "node:path";
import { launch, MIN, openTab, serve, sleep } from "../screen-fit/browser.mjs";

const OUT = process.env.OUT || "/tmp/librarian"; fs.mkdirSync(OUT, { recursive: true });
const ONLY = process.env.ONLY ?? "";
const UID = MIN.books[0].user_id;
const SUBJECTS = {
  "Ancient History": ["SPQR", "The Histories Herodotus", "Persian Fire", "Rubicon", "The Twelve Caesars", "1177 BC"],
  "Money & Investing": ["The Intelligent Investor", "Thinking in Bets", "A Random Walk Down Wall Street", "The Psychology of Money", "Trading_in_the_Zone_final(2)", "Market Wizards"],
  "Science Fiction": ["Dune", "Neuromancer", "Hyperion", "The Left Hand of Darkness", "Foundation", "Snow Crash", "Blindsight"],
  "Philosophy": ["Meditations", "Letters from a Stoic", "The Republic", "Beyond Good and Evil", "Being and Time"],
  "Biology & Medicine": ["The Selfish Gene", "Gray's Anatomy", "The Emperor of All Maladies", "I Contain Multitudes", "Why We Sleep"],
  "Cooking": ["Salt Fat Acid Heat", "On Food and Cooking", "The Food Lab", "Ottolenghi Simple"],
  "Programming": ["Clean Code", "SICP", "The Pragmatic Programmer", "Designing Data-Intensive Applications", "Crafting Interpreters"],
};
const ALL = Object.entries(SUBJECTS).flatMap(([s, t]) => t.map((title) => [title, s]));
const OLD = ["stuff", "to read", "new", "Sci fi", "scifi books", "Investing", "trading", "money", "Cook books", "Rome", "History?", "Code", "programming stuff", "misc", "philosophy 2", "For Anna"];
const id = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
function library() {
  const books = ALL.map(([title], i) => ({ ...MIN.books[0], id: id(5000 + i), title, file_name: `${title}.pdf`, page_count: 120 + ((i * 97) % 600), created_at: new Date(Date.now() - i * 864e5).toISOString(), category: null, tags: [], summary: null, deleted_at: null }));
  return {
    books,
    chapters: [],
    book_folders: OLD.map((name, i) => ({ id: id(7000 + i), user_id: UID, name, sort_index: 0, created_at: new Date(Date.now() - i * 1e7).toISOString(), summary: null })),
    // Every third book is nowhere; the rest stand more or less at random.
    book_shelf_members: books.flatMap((b, i) => (i % 3 === 2 ? [] : [{ book_id: b.id, folder_id: id(7000 + ((i * 7) % 16)), user_id: UID }])),
    user_settings: [{ ...MIN.user_settings[0], openrouter_api_key: "sk-or-v1-test", selected_model: "google/gemini-3.5-flash" }],
  };
}
// The scripted model: knows every title; forgets one book in each list the first time it is asked.
const fakeModel = `
  const WHERE = ${JSON.stringify(Object.fromEntries(ALL.concat([["The Martian", "Science Fiction"]])))};
  const real = window.fetch; window.__asked = []; window.__forgot = {};
  window.fetch = async (input, init) => {
    const url = String(input?.url ?? input);
    if (!url.includes("chat/completions")) return real(input, init);
    const body = JSON.parse(init.body), [sys, user] = body.messages.map((m) => m.content);
    window.__asked.push(sys.slice(0, 40));
    await new Promise((r) => setTimeout(r, window.__slow ?? 500));
    const say = (o) => new Response(JSON.stringify({ choices: [{ message: { role: "assistant", content: "Here is the answer.\\n" + JSON.stringify(o) }, finish_reason: "stop" }], usage: { prompt_tokens: 900, completion_tokens: 200 } }), { headers: { "content-type": "application/json" } });
    if (window.__broken) return new Response(JSON.stringify({ error: { message: "Insufficient credits", code: 402 } }), { status: 402 });
    if (sys.startsWith("You are a professional")) {
      const E = Object.fromEntries([...user.matchAll(/^(E\\d+)\\. (.+?) \\(\\d+ book/gm)].map((m) => [m[2], m[1]]));
      const from = { "Science Fiction": ["Sci fi", "scifi books"], "Money & Investing": ["Investing", "trading", "money"], "Cooking": ["Cook books"], "Ancient History": ["Rome", "History?"], "Programming": ["Code", "programming stuff"], "Philosophy": ["philosophy 2"] };
      return say({ shelves: ${JSON.stringify(Object.keys(SUBJECTS))}.map((name) => ({ name, holds: "Books about " + name.toLowerCase(), from: (from[name] ?? []).map((n) => E[n]).filter(Boolean) })), personal: E["For Anna"] ? [E["For Anna"]] : [] });
    }
    const S = Object.fromEntries([...user.matchAll(/^(S\\d+)\\. ([^—\\n]+)/gm)].map((m) => [m[2].trim(), m[1]]));
    const out = {};
    for (const m of user.split("Books:")[1].matchAll(/^(\\d+)\\. (.+)$/gm)) { const t = Object.keys(WHERE).find((w) => m[2].startsWith(w.replace(/_/g, " "))); out[m[1]] = S[WHERE[t]] ?? "?"; }
    const k = Object.keys(out); if (k.length > 5 && !window.__forgot[user]) { window.__forgot[user] = 1; delete out[k[2]]; }
    return say(out);
  };`;

const site = await serve(path.resolve(process.env.DIST || "dist")), chrome = await launch();
let bad = 0;
const ok = (who, what, yes, more = "") => { if (!yes) bad++; console.log(`${yes ? "ok  " : "FAIL"} [${who}] ${what}${yes ? "" : ` ${more}`}`); };
const SEEN = ["setup_wizard_done", "cc_reel_moved", "cc_reader_tap_hint", "reel_moved_notice"];
async function open(size, o = {}) {
  const tables = o.tables ?? library();
  const tab = await openTab(chrome.port, site.origin, { signedIn: true, seen: SEEN, theme: o.theme, tables, refuse: o.refuse, missing: o.account ? [] : ["library_librarian"] });
  await tab.send("Page.addScriptToEvaluateOnNewDocument", { source: fakeModel + (o.before ?? "") });
  if (o.motion) await tab.send("Emulation.setEmulatedMedia", { features: [] });
  await tab.size(...size);
  await tab.goto("#/");
  return { tab, tables, text: () => tab.ev("document.body.innerText"), press: (label) => tab.ev(`(() => { const b = [...document.querySelectorAll("button,[role=menuitem],[role=radio],[role=switch]")].find((b) => ((b.getAttribute("aria-label") || "") + " " + b.textContent).includes(${JSON.stringify(label)}) && b.getClientRects().length); if (!b) return false; b.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, button: 0 })); b.click(); return true; })()`) };
}
const toLibrary = (t) => t.tab.ev(`[...document.querySelectorAll("[aria-label=Library]")].find((b) => b.getClientRects().length)?.click()`);
const named = (t) => t.tables.book_folders.map((f) => f.name).sort();
const shelfOf = (t, title) => { const b = t.tables.books.find((x) => x.title === title); return t.tables.book_shelf_members.filter((m) => m.book_id === b.id).map((m) => t.tables.book_folders.find((f) => f.id === m.folder_id)?.name); };
const settled = (t) => t.tab.until(`document.querySelector(".cc-librarian-line")?.innerText.includes("Put back")`, 20000);

const stand = (t) => JSON.stringify(t.tables.book_shelf_members.map((m) => m.book_id + m.folder_id).sort());
const RUNS = {
  async trash() {
    const tables = library(); tables.books.find((b) => b.title === "Dune").deleted_at = new Date().toISOString();
    const t = await open([360, 740, true], { tables, before: "window.__broken = true;" });
    await toLibrary(t); await sleep(1500);
    await t.press("More library actions"); await sleep(300); await t.press("Trash");
    ok("trash", "the deleted book is in the Trash", await t.tab.until(`document.body.innerText.includes("Dune")`, 5000));
    await t.press("Restore"); await sleep(1500);
    ok("trash", "and can be restored", tables.books.find((b) => b.title === "Dune").deleted_at === null && !/could ?n.t|failed/i.test(await t.text()), (await t.text()).slice(-300));
    await t.tab.close();
  },
  // The line goes dead in the middle of the move, and stays dead.
  async cut() {
    let dead = false, over = false;
    const t = await open([360, 740, true], { refuse: (table, method) => { if (!over && method === "PATCH" && table === "book_folders") dead = true; return dead; } });
    await toLibrary(t); const names = named(t).join(), stood = stand(t);
    await t.tab.until("document.body.innerText.includes('Put back')", 20000);
    await sleep(1500);
    ok("cut", "it stopped in the middle", dead && named(t).join() !== names);
    dead = false; over = true; await t.tab.goto("#/"); await toLibrary(t);
    const refuseNone = await t.tab.until(`document.querySelector(".cc-librarian-line")?.innerText.includes("Put back")`, 8000);
    ok("cut", "after opening the app again the way back is there", refuseNone);
    await t.press("Put back").catch(() => {}); await sleep(2500);
    ok("cut", "and it puts everything right", named(t).join() === names && stand(t) === stood, named(t).join());
    await t.tab.close();
  },
  // No usable answer ever: it must not pay again at every opening.
  async thrift() {
    const t = await open([360, 740, true], { before: "window.__broken = true;" });
    for (let i = 0; i < 3; i++) { await toLibrary(t); await sleep(7000); await t.tab.ev("localStorage.setItem('asks', (+localStorage.getItem('asks') || 0) + __asked.length)"); if (i < 2) await t.tab.goto("#/"); }
    const n = await t.tab.ev("+localStorage.getItem('asks')");
    ok("thrift", "three openings, one attempt", n > 0 && n <= 2, `${n} requests`);
    await t.tab.close();
  },
  // Off on the phone is off on the laptop, and moved by hand there counts here.
  async devices() {
    const tables = { ...library(), library_librarian: [] };
    const dune = tables.books.find((b) => b.title === "Dune").id, rome = tables.book_folders.find((f) => f.name === "Rome").id;
    tables.book_shelf_members = tables.book_shelf_members.filter((m) => m.book_id !== dune).concat({ book_id: dune, folder_id: rome, user_id: UID });
    tables.library_librarian.push({ user_id: UID, state: { on: true, hands: [dune], own: [], at: 5 } });
    const t = await open([956, 506], { tables, account: true });
    await toLibrary(t); await settled(t);
    ok("devices", "a book moved by hand on another device stays, with its shelf", shelfOf(t, "Dune").join() === "Rome", shelfOf(t, "Dune").join());
    await sleep(1500);
    ok("devices", "the account knows how to put it back", !!t.tables.library_librarian[0].state.undo && t.tables.library_librarian[0].state.hands.includes(dune));
    await t.tab.close();
    const off = { ...library(), library_librarian: [{ user_id: UID, state: { on: false, onAt: 5, at: 5 } }] };
    const u = await open([360, 740, true], { tables: off, account: true });
    await toLibrary(u); await sleep(8000);
    ok("devices", "off on one device is off on all", (await u.tab.ev("__asked.length")) === 0);
    await u.tab.close();
  },
  async tidy() {
    const t = await open([360, 740, true]);
    await toLibrary(t);
    const before = named(t), stood = JSON.stringify([...t.tables.book_shelf_members].map((m) => m.book_id + m.folder_id).sort());
    await t.tab.until(`!!document.querySelector(".cc-librarian-line[data-busy]")`, 9000);
    await t.tab.shot(`${OUT}/phone-busy.png`);
    ok("tidy", "sorts by itself", await settled(t), (await t.text()).slice(0, 300));
    ok("tidy", "seven shelves, and Anna's", named(t).length === 8 && named(t).includes("For Anna"), named(t).join());
    ok("tidy", "every book is on the right shelf", ALL.every(([b, s]) => shelfOf(t, b).includes(s)), ALL.filter(([b, s]) => !shelfOf(t, b).includes(s)).map((x) => x[0]).join());
    ok("tidy", "the page shows them", (await t.tab.ev(`[...document.querySelectorAll(".cc-case-name")].map((x) => x.textContent).join()`)).includes("Science Fiction"));
    await t.tab.shot(`${OUT}/phone-done.png`);
    await t.press("More library actions"); await sleep(300); await t.tab.shot(`${OUT}/phone-menu.png`);
    await t.press("Librarian"); await sleep(500); await t.tab.shot(`${OUT}/phone-sheet.png`);
    await t.press("Put the shelves back"); await sleep(1500);
    ok("tidy", "undo puts back names", JSON.stringify(named(t)) === JSON.stringify(before), named(t).join());
    ok("tidy", "undo puts back every book", JSON.stringify([...t.tables.book_shelf_members].map((m) => m.book_id + m.folder_id).sort()) === stood);
    const asked = await t.tab.ev("__asked.length"); await sleep(6500);
    ok("tidy", "and then it keeps off", (await t.tab.ev("__asked.length")) === asked);
    ok("tidy", "no page errors", t.tab.errors.length === 0, t.tab.errors.join(" / "));
    await t.tab.close();
  },
  async file() {
    const t = await open([956, 506]);
    await toLibrary(t); await settled(t);
    await t.press("Hide this");
    const names = named(t).join(), stood = t.tables.book_shelf_members.length;
    t.tables.books.unshift({ ...t.tables.books[0], id: id(5900), title: "The Martian", created_at: new Date().toISOString() });
    await t.tab.goto("#/"); await toLibrary(t);
    ok("file", "a new book finds its shelf", await t.tab.until(`document.body.innerText.includes("is on Science Fiction")`, 15000));
    await t.tab.shot(`${OUT}/desk-filed.png`);
    ok("file", "nothing else moves", named(t).join() === names && t.tables.book_shelf_members.length === stood + 1);
    await t.press("Undo"); await sleep(1200);
    ok("file", "undo takes it off, and it stays off", shelfOf(t, "The Martian").length === 0);
    await sleep(6500);
    ok("file", "the reader's choice is kept", shelfOf(t, "The Martian").length === 0);
    await t.tab.close();
  },
  async views() {
    for (const [w, h, touch] of [[360, 740, true], [360, 400, true], [476, 506, false], [956, 506, false], [1440, 900, false]]) {
      const t = await open([w, h, touch], { before: "window.__broken = true;" });
      await toLibrary(t);
      await t.tab.until(`!!document.querySelector(".cc-view-switch")`);
      for (const v of ["Covers", "List", "Shelves", "Covers"]) {
        await t.press(v); await sleep(350);
        const s = JSON.parse(await t.tab.ev(`JSON.stringify((() => { const e = document.querySelector(".cc-view-switch"), r = e?.getBoundingClientRect(); return { on: e?.querySelector("[aria-checked=true]")?.textContent, left: r?.left, top: r?.top, wide: document.documentElement.scrollWidth - innerWidth, out: [...document.querySelectorAll(".cc-view-switch button,[aria-label='More library actions'],[data-tour=add-books]")].some((b) => { const q = b.getBoundingClientRect(); return q.right > innerWidth + 1 || q.width < 20 || (b.getAttribute("role") === "radio" && b.scrollWidth > b.clientWidth + 1); }) }; })())`));
        ok(`${w}x${h}`, `${v}: the switch is there, in its place, and nothing sticks out`, s.on === v && s.wide <= 0 && !s.out && s.top < 190, JSON.stringify(s));
        if (v !== "Covers" || w === 360) await t.tab.shot(`${OUT}/${w}x${h}-${v}.png`);
      }
      await t.tab.goto("#/"); await toLibrary(t); await sleep(500);
      ok(`${w}x${h}`, "the choice is remembered", await t.tab.until(`document.querySelector(".cc-view-switch [aria-checked=true]")?.textContent === "Covers"`));
      if (t.tab.errors.length) ok(`${w}x${h}`, "no page errors", false, t.tab.errors.join(" / "));
      await t.tab.close();
    }
  },
  async trouble() {
    const t = await open([360, 740, true], { before: "window.__broken = true;" });
    await toLibrary(t); const before = named(t).join();
    await t.tab.until("__asked.length > 0", 12000); await sleep(1500);
    ok("trouble", "no credit: nothing moves", named(t).join() === before);
    await t.press("More library actions"); await sleep(300); await t.press("Librarian"); await sleep(400);
    ok("trouble", "and the panel says why", /credit/i.test(await t.text()), (await t.text()).slice(-500));
    await t.tab.shot(`${OUT}/phone-trouble.png`);
    await t.tab.ev("window.__broken = false; window.__slow = 3000"); await t.press("Sort my library"); await sleep(1200);
    ok("trouble", "Stop stops it", await t.press("Stop")); await sleep(3500);
    ok("trouble", "and nothing moved", named(t).join() === before);
    await t.tab.close();
  },
};
try { await Promise.all(Object.entries(RUNS).filter(([n]) => !ONLY || ONLY.split(",").includes(n)).map(([n, f]) => f().catch((e) => ok(n, "finished", false, e.stack)))); }
finally { await chrome.close(); site.close(); }
console.log(bad ? `${bad} failed` : "all good");
process.exit(bad ? 1 : 0);
