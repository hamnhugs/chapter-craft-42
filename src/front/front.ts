// The front page is a book you can talk to. Asking lights the words that answer
// and turns to their page; "Read me this page" follows the voice word by word.
// No AI and nothing sent: see pages.ts. Plain DOM, because the app isn't here.
import { answer } from "./pages";
import clips from "./clips.json";
import { type Clip, keyOf, onPage, pageCalled, SAID, startsOf } from "./spoken";
import { startWorm } from "./worm";

interface Heard { results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal: boolean }> }
interface Ear { lang: string; interimResults: boolean; onresult: ((e: Heard) => void) | null; onerror: ((e: { error: string }) => void) | null; onend: (() => void) | null; start(): void; abort(): void }

let hush = () => {};
export const stopDemo = () => hush();

/** Splits an element's text into one <span> per word, once, keeping its links. */
export function wordsOf(el: HTMLElement): HTMLElement[] {
  if (!el.dataset.split) {
    el.dataset.split = "1";
    const walk = document.createTreeWalker(el, NodeFilter.SHOW_TEXT), texts: Text[] = [];
    while (walk.nextNode()) texts.push(walk.currentNode as Text);
    for (const t of texts) {
      if (!t.data.trim()) continue;
      const bits = t.data.replace(/\s+/g, " ").split(/( )/).filter(Boolean).map((w) => {
        if (w === " ") return w;
        const s = document.createElement("span");
        s.className = "fd-w"; s.textContent = w;
        return s;
      });
      t.replaceWith(...bits);
    }
  }
  return [...el.querySelectorAll<HTMLElement>(".fd-w")];
}

/** Whole sentences, a few at a time: Chrome's network voices die on long ones. */
export function chunksOf(words: string[]): { from: number; to: number }[] {
  const out: { from: number; to: number }[] = [];
  let from = 0;
  words.forEach((w, i) => { if (/[.?!]["”’]?\s*$/.test(w) || i === words.length - 1) { out.push({ from, to: i + 1 }); from = i + 1; } });
  return out;
}

export function startDemo(): void {
  const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T | null;
  const front = $("front"), dock = $("fd-dock"), reply = $("fd-reply"), said = $("fd-answer"), sayIt = $<HTMLButtonElement>("fd-say"), stage = $("fd-stage");
  if (!front || !dock || !reply || !said || !sayIt || !stage) return;
  const all = <T extends HTMLElement>(q: string) => [...front.querySelectorAll<T>(q)];
  const worm = startWorm(all("[data-worm]"));
  const smooth = (): ScrollBehavior => (matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth");
  const leaves = all(".fd-leaf"), hears = all<HTMLButtonElement>("[data-hear]"), mics = all<HTMLButtonElement>("[data-mic]");
  const speech = "speechSynthesis" in window && typeof SpeechSynthesisUtterance !== "undefined" ? window.speechSynthesis : null;
  /** Bumped by every new thing said or stopped, so an old voice can't carry on. */
  let turn = 0, tick = 0, byVoice = false, quietTurns = 0;

  // The first page's button is in words, the others are a small speaker.
  const label = (b: HTMLButtonElement, on: boolean) => {
    if (on) b.setAttribute("aria-pressed", "true"); else b.removeAttribute("aria-pressed");
    const words = on ? "Stop" : "Read me this page";
    if (b.classList.contains("fd-small")) b.setAttribute("aria-label", words); else b.textContent = words;
  };

  hush = () => {
    turn++; clearInterval(tick); speech?.cancel(); stopClip();
    front.querySelectorAll(".fd-now").forEach((w) => w.classList.remove("fd-now"));
    front.querySelectorAll(".fd-reading").forEach((w) => w.classList.remove("fd-reading"));
    hears.forEach((b) => label(b, false));
    sayIt.textContent = "Hear it";
    worm.mood("idle");
  };

  // The recordings. One player for all of them: a phone that let it play once,
  // on a tap, lets it play again after a spoken question.
  const player = new Audio();
  player.preload = "auto";
  let stopClip = () => {};
  const clipFor = (words: string[]) => (clips as Record<string, Clip>)[keyOf(words.join(""))];
  const allowSound = () => {
    const any = Object.values(clips as Record<string, Clip>)[0];
    if (!any || player.src) return;
    player.muted = true; player.src = `./voice/${any.file}`;
    player.play().then(() => { if (player.muted) player.pause(); }, () => {});
  };
  /** Plays a recording from one word on. The lit word is read off the player on
   *  every frame, so a slow network or a stall can't pull the two apart.
   *  Null: it would not play, so the device's own voice should say it. */
  function play(clip: Clip, words: string[], from: number, on: (i: number) => void): Promise<boolean | null> {
    const starts = startsOf(words, clip.at), mine = turn;
    return new Promise((done) => {
      let raf = 0, i = from - 1, heard = false;
      const late = window.setTimeout(() => { if (!heard) { player.pause(); end(null); } }, 5000);
      const end = (r: boolean | null) => { cancelAnimationFrame(raf); clearTimeout(late); player.onended = player.onerror = null; stopClip = () => {}; done(r); };
      const frame = () => {
        raf = requestAnimationFrame(frame);
        if (player.paused || player.seeking || player.readyState < 2) return;
        heard = true;
        let n = Math.max(i, from); while (n + 1 < words.length && starts[n + 1] <= player.currentTime) n++;
        if (n > i) { i = n; on(n); worm.word(words[n].length); }
      };
      stopClip = () => { player.pause(); end(false); };
      player.onended = () => end(mine === turn);
      player.onerror = () => end(heard ? false : null);
      player.muted = false;
      player.src = `./voice/${clip.file}${from ? `#t=${starts[from]}` : ""}`;
      player.play().then(() => {}, () => { if (mine === turn && !heard) end(null); });
      raf = requestAnimationFrame(frame);
    });
  }

  /** Says the words from number `from` on; `on` gets each word's number.
   *  Resolves true when it got to the end. */
  async function speak(all: string[], on: (i: number) => void, from = 0): Promise<boolean> {
    const mine = turn, clip = clipFor(all);
    worm.mood("speak");
    if (clip) {
      const got = await play(clip, all, from, on);
      if (got !== null || mine !== turn) return !!got && mine === turn;
    }
    return speakHere(all.slice(from), (i) => on(from + i));
  }

  /** The device's own voice: for anything not recorded, or when sound won't load. */
  async function speakHere(words: string[], on: (i: number) => void): Promise<boolean> {
    const mine = turn;
    for (const c of chunksOf(words)) {
      const part = words.slice(c.from, c.to), text = part.join("");
      const starts: number[] = []; part.reduce((n, w) => { starts.push(n); return n + w.length; }, 0);
      await new Promise<void>((done) => {
        let i = -1, real = false, over = false, wait = 0;
        const end = () => { if (over) return; over = true; clearInterval(tick); clearTimeout(wait); done(); };
        const to = (n: number) => { if (n <= i || mine !== turn) return; i = n; on(c.from + n); worm.word(part[n].length); };
        // Many phone voices never say where they are, so the words keep their own time until one does.
        const guess = (last: () => void) => {
          let at = 0, ms = 0; to(0);
          clearInterval(tick);
          tick = window.setInterval(() => {
            if (mine !== turn) return end();
            if (real) return clearInterval(tick);
            ms += 50;
            if (ms >= 130 + part[at].length * 48 + (/[.?!,]/.test(part[at]) ? 180 : 0)) { ms = 0; if (++at < part.length) to(at); else { clearInterval(tick); last(); } }
          }, 50);
        };
        if (!speech) return guess(end);
        const u = new SpeechSynthesisUtterance(text);
        u.lang = "en-US";
        u.onstart = () => { clearTimeout(wait); if (mine === turn) guess(() => {}); };
        u.onboundary = (e) => { if (e.name && e.name !== "word") return; real = true; let n = starts.length - 1; while (n > 0 && starts[n] > e.charIndex) n--; to(n); };
        u.onend = end;
        u.onerror = (e) => { if (e.error === "canceled" || e.error === "interrupted" || mine !== turn) end(); else guess(end); };
        // No voice on this device: go through the words in silence.
        wait = window.setTimeout(() => { u.onstart = null; if (mine === turn) guess(end); }, 2500);
        speech.speak(u);
      });
      if (mine !== turn) return false;
    }
    return true;
  }

  async function readFrom(n: number) {
    hush();
    let mine = turn;
    for (let i = n; i < leaves.length; i++) {
      const text = leaves[i].querySelector<HTMLElement>("[data-read]");
      if (!text) break;
      const spans = wordsOf(text), button = leaves[i].querySelector<HTMLButtonElement>("[data-hear]");
      if (button) label(button, true);
      text.classList.add("fd-reading");
      if (i > n) leaves[i].scrollIntoView({ behavior: smooth(), block: "start" });
      const done = await speak(spans.map((s) => `${s.textContent} `), (w) => {
        spans.forEach((s, k) => s.classList.toggle("fd-now", k === w));
        const y = spans[w].getBoundingClientRect();
        if (y.bottom > innerHeight - 150 || y.top < 0) spans[w].scrollIntoView({ behavior: smooth(), block: "center" });
      });
      if (!done || mine !== turn) return;
      hush(); mine = turn;
    }
  }

  function light(id: string) {
    const words = $(id);
    if (!words) return;
    front!.querySelectorAll(".fd-lit").forEach((x) => x.classList.remove("fd-lit"));
    void words.offsetWidth; // so asking twice lights it twice
    words.classList.add("fd-lit");
    const top = words.getBoundingClientRect().top + scrollY - Math.min(innerHeight * 0.3, 220);
    scrollTo({ top, behavior: smooth() });
  }

  function tell(text: string, aloud: boolean) {
    said!.textContent = text;
    reply!.hidden = false; dock!.hidden = false;
    sayIt!.hidden = !speech;
    if (!aloud) return worm.nod();
    hush();
    const mine = turn;
    sayIt!.textContent = "Stop";
    void speak((text.match(/\S+\s*/g) ?? []), () => {}).then((ok) => {
      if (mine !== turn) return;
      hush();
      if (ok && byVoice) listen(); // hands free: it answers, then listens again
    });
  }

  // The desk: five books, each one left part way through. Going back to a book
  // carries on from the word it was stopped at, because that is the promise.
  const desk = $("fd-desk")!, hi = $("fd-hi")!, slip = $("fd-slip")!;
  const vols = [...desk.querySelectorAll<HTMLElement>("[data-book]")], left = new Map<string, number>();
  let found = false;
  const open = (ids: string[]) => vols.forEach((v) => {
    const on = ids.includes(v.dataset.book!);
    v.toggleAttribute("data-open", on);
    v.querySelector("button")!.setAttribute("aria-expanded", String(on));
    if (!on || ids.length === 1) v.querySelector(".fd-lit")?.classList.remove("fd-lit");
  });
  const toDesk = () => { reply!.hidden = true; dockNow(); const r = stage!.getBoundingClientRect(); if (r.top < 0 || r.bottom > innerHeight) stage!.scrollIntoView({ behavior: smooth(), block: r.height < innerHeight ? "center" : "start" }); };
  /** Says it in the worm's bubble, aloud if they spoke, and then listens again. */
  async function bubble(text: string, aloud: boolean) {
    hi.textContent = text;
    if (!aloud) return worm.nod();
    const mine = turn;
    const ok = await speak(text.match(/\S+\s*/g) ?? [], () => {});
    if (ok && mine === turn) { hush(); if (byVoice) listen(); }
  }
  async function readBook(id: string) {
    const v = vols.find((x) => x.dataset.book === id)!, title = v.querySelector("b")!.textContent!, place = v.querySelector(".fd-spine span")!.textContent!;
    found = false;
    open([id]); toDesk();
    hi.textContent = `${title}, ${place}. ${left.get(id) ? "Right where you stopped." : "Reading on."}`;
    const text = v.querySelector<HTMLElement>("[data-passage]")!, spans = wordsOf(text), from = left.get(id) ?? 0, mine = turn;
    text.classList.add("fd-reading");
    const ok = await speak(spans.map((s) => s.textContent! + (/\s$/.test(s.textContent!) ? "" : " ")), (w) => { left.set(id, w); spans.forEach((s, k) => s.classList.toggle("fd-now", k === w)); }, from);
    if (!ok || mine !== turn) return;
    left.delete(id); hush();
    hi.textContent = "Where next? I’ll remember this page.";
    if (byVoice) listen();
  }
  function askShelf(aloud: boolean) {
    found = true;
    open(["walden", "frankenstein"]); toDesk();
    for (const id of ["walden", "frankenstein"]) {
      const text = desk.querySelector<HTMLElement>(`[data-book="${id}"] [data-passage]`)!, stop = id === "walden" ? /time\.$/ : /miserable;$/;
      const spans = wordsOf(text), end = spans.findIndex((s) => stop.test(s.textContent!));
      spans.forEach((s, i) => s.classList.toggle("fd-mark", i <= end));
    }
    void bubble(SAID.found, aloud);
  }
  function save(aloud: boolean) {
    toDesk();
    if (!found) return void bubble(SAID.nothing, aloud);
    slip.hidden = false;
    if (slip.getBoundingClientRect().bottom > innerHeight || stage!.offsetHeight > innerHeight) slip.scrollIntoView({ behavior: smooth(), block: "center" });
    void bubble(aloud ? SAID.saved : `Saved, with both places.${Listener ? " Now tap the microphone and try it out loud." : ""}`, aloud);
  }
  vols.forEach((v) => v.querySelector("button")!.addEventListener("click", () => { byVoice = false; const on = v.hasAttribute("data-open") && !found; hush(); if (on) { open([]); hi.textContent = "Place kept. Where next?"; } else void readBook(v.dataset.book!); }));

  function ask(question: string, aloud = false) {
    if (!question.trim()) return;
    hush();
    const r = answer(question);
    if (r.do === "stop") { byVoice = false; reply!.hidden = true; return dockNow(); }
    if (r.do === "book") return void readBook(r.book);
    if (r.do === "shelf") return askShelf(aloud);
    if (r.do === "save") return save(aloud);
    if (r.do === "start") { byVoice = false; location.hash = "#/auth?new=1"; return; }
    if (r.do === "read") { byVoice = false; reply!.hidden = true; const n = Math.max(0, leaves.findIndex((l) => l.getBoundingClientRect().bottom > innerHeight * 0.4)); leaves[n].scrollIntoView({ behavior: smooth(), block: "start" }); return void readFrom(n >= leaves.length - 1 ? 0 : n); }
    if (r.do === "page") { leaves[r.page - 1].scrollIntoView({ behavior: smooth(), block: "start" }); return tell(pageCalled(r.page, leaves[r.page - 1].querySelector("h2")?.textContent ?? ""), aloud); }
    if (r.do === "line") {
      light(r.line);
      const page = $(r.line)?.closest(".fd-leaf")?.id.slice(1);
      return tell(onPage(r.say, page), aloud);
    }
    tell(r.say, aloud);
    if (r.do === "none" && !aloud) worm.mood("oops");
  }

  // The microphone, where the browser has one to offer.
  const w = window as unknown as Record<string, (new () => Ear) | undefined>;
  const Listener = w.SpeechRecognition ?? w.webkitSpeechRecognition;
  let ear: Ear | null = null;
  const deaf = () => { mics.forEach((b) => b.removeAttribute("aria-pressed")); ear = null; };
  function listen() {
    if (!Listener) return;
    hush();
    const e = (ear = new Listener()), box = stage!.dataset.away ? $<HTMLInputElement>("fd-q2") : $<HTMLInputElement>("fd-q");
    let heard = "", failed = "";
    e.lang = "en-US"; e.interimResults = true;
    e.onresult = (x) => {
      heard = [...Array(x.results.length).keys()].map((i) => x.results[i][0].transcript).join(" ");
      if (box) box.value = heard;
    };
    e.onerror = (x) => { failed = x.error; };
    e.onend = () => {
      if (ear !== e) return;
      deaf(); worm.mood("idle");
      if (box) box.value = "";
      if (heard.trim()) { quietTurns = 0; return ask(heard, true); }
      if (failed && failed !== "no-speech" && failed !== "aborted") { byVoice = false; return tell("I can’t use the microphone here. You can type to me instead.", false); }
      if (quietTurns++ >= 1) byVoice = false; else if (byVoice) listen();
    };
    try { e.start(); worm.mood("listen"); mics.forEach((b) => b.setAttribute("aria-pressed", "true")); } catch { deaf(); byVoice = false; }
  }
  if (Listener) mics.forEach((b) => {
    b.hidden = false;
    b.addEventListener("click", () => {
      if (ear) { const e = ear; byVoice = false; deaf(); e.abort(); worm.mood("idle"); return; }
      byVoice = true; quietTurns = 0; allowSound(); listen();
    });
  });

  all<HTMLFormElement>("[data-ask]").forEach((f) => {
    const box = f.querySelector("input")!;
    f.addEventListener("submit", (e) => { e.preventDefault(); byVoice = false; const q = box.value || (box.id === "fd-q" ? box.placeholder : ""); box.value = ""; box.blur(); ask(q); });
    box.addEventListener("focus", () => { if (!ear) worm.mood("watch"); });
    box.addEventListener("blur", () => { if (!ear) worm.mood("idle"); });
  });
  all<HTMLAnchorElement>("[data-q]").forEach((a) => a.addEventListener("click", (e) => { e.preventDefault(); byVoice = false; ask(a.dataset.q!); }));
  hears.forEach((b) => {
    b.hidden = false;
    b.addEventListener("click", () => { byVoice = false; if (b.getAttribute("aria-pressed")) hush(); else void readFrom(leaves.indexOf(b.closest(".fd-leaf") as HTMLElement)); });
  });
  sayIt.addEventListener("click", () => { byVoice = false; if (sayIt.textContent === "Stop") hush(); else tell(said.textContent ?? "", true); });
  $("fd-shut")?.addEventListener("click", () => { byVoice = false; hush(); reply.hidden = true; dockNow(); });
  $("fd-pet")?.addEventListener("click", () => worm.pet());
  document.addEventListener("keydown", (e) => { if (e.key === "Escape" && !reply.hidden) { byVoice = false; hush(); reply.hidden = true; dockNow(); } });

  // It reads its own headline once, without a sound, so a glance shows what it does.
  const title = $("fd-h1");
  if (title && !matchMedia("(prefers-reduced-motion: reduce)").matches && scrollY < 40) {
    const spans = wordsOf(title), mine = turn;
    title.classList.add("fd-reading");
    let i = -1;
    const next = () => {
      if (mine !== turn) return;
      spans[i]?.classList.remove("fd-now");
      if (++i >= spans.length) { title.classList.remove("fd-reading"); return worm.mood("idle"); }
      spans[i].classList.add("fd-now"); worm.word(spans[i].textContent!.length);
      setTimeout(next, 260);
    };
    setTimeout(() => { if (mine === turn) { worm.mood("speak"); next(); } }, 700);
  }

  // The bar at the bottom comes in once the first question box is out of sight.
  const dockNow = () => { dock.hidden = !stage.dataset.away && !!reply.hidden; };
  const box = stage.querySelector("form")!;
  new IntersectionObserver((list) => { const e = list[list.length - 1]; if (e.isIntersecting || e.boundingClientRect.top > 0) delete stage.dataset.away; else stage.dataset.away = "1"; dockNow(); }).observe(box);
  addEventListener("pagehide", () => { byVoice = false; hush(); });
}
