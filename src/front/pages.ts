// What the front page can be asked. No AI: a question is matched to a line that
// is printed on the page, and the worm says it in a few words. If nothing
// matches it says so. `line` is the id of the words that get lit.
export interface Line { line: string; say: string; ask: RegExp }

export const LINES: Line[] = [
  { line: "w-after", say: "You connect an OpenRouter account. It has free AI with a daily limit, or you can pay for a smarter one.", ask: /\b(after|run out|ran out|used up|how many|limit\w*|open ?router|then what|api|keys?|tokens?)\b/g },
  { line: "w-free", say: "Yes, starting is free, with no card. Reading aloud is free too.", ask: /\b(free|costs?|price\w*|pay\w*|money|card|subscri\w+|trial|dollars?|cheap|expensive|plans?|how much|catch)\b/g },
  { line: "w-iphone", say: "There is no iPhone app. On an iPhone, use the website.", ask: /\b(iphones?|ios|ipads?|apple|app store|safari)\b/g },
  { line: "w-android", say: "Yes. The Android app is a download from us. It isn’t on Google Play yet.", ask: /\b(android|google play|play store|apk|download|install|screen (is )?(off|locked)|locked|pocket|samsung|pixel|app)\b/g },
  { line: "w-over", say: "A few things. For one, you have to tap to pause the book before you talk.", ask: /\b(can ?no?t|cant|can’t|can't|limits|limitations?|weak\w*|downsides?|bad|holes?|missing|interrupt|talk over|worst|problems?)\b/g },
  { line: "w-wrong", say: "It can be wrong. That is why it shows you the words, so you can check.", ask: /\b(wrong|mistakes?|accura\w+|trust|lie|lies|lying|hallucinat\w+|make (things|stuff|it) up|made up|correct|reliable|true)\b/g },
  { line: "w-page", say: "It gives you a page number. Tap it, and your book opens there with the words lit up.", ask: /\b(pages?|sources?|cit\w+|proof|prove|where (did|does)|quotes?|found|show me|reference\w*|highlight\w*)\b/g },
  { line: "w-paper", say: "Yes. Take photos of the pages, then listen or ask.", ask: /\b(paper\w*|physical|photos?|pictures?|camera|scan\w*|print\w*|hardcover|library book|textbooks?)\b/g },
  { line: "w-shelf", say: "Yes. Ask, and it tells you which of your books said it.", ask: /\b(search|all (of )?(my|your|the) books|(whole|entire) (shelf|library)|(every|each|several|many|multiple|five|ten) books?|books at once|which (book|one)|compare|across|somewhere)\b/g },
  { line: "w-move", say: "Say “next page”, “go to page 42” or “open my library”, and the screen does it.", ask: /\b(commands?|what (can|do|should) i say|control\w*|navigat\w*|turn\w* (the )?pages?|next page|without touching)\b/g },
  { line: "w-notes", say: "Yes. Say “save that”, and the answer goes in your notebook with its page.", ask: /\b(notes?|notebooks?|sav(e|ed|ing)|remember|stud(y|ying)|exams?|school|class|students?|homework)\b/g },
  { line: "w-files", say: "Bookworm takes PDFs and EPUBs.", ask: /\b(pdfs?|epubs?|files?|formats?|upload\w*|add|kindle|docx?|word (file|doc\w*)|mobi|bring|my own|own books?|which books|what books|any books?|audible)\b/g },
  { line: "w-delete", say: "Yes. Delete your account and your books go with it.", ask: /\b(delet\w+|remove|cancel|erase|get rid|quit|leave)\b/g },
  { line: "w-sell", say: "No ads from other companies, and your data isn’t sold.", ask: /\b(sell\w*|sold|ads?|advert\w*|data|track\w*)\b/g },
  { line: "w-ai", say: "The parts of your book it needs go to an AI company, so it can answer.", ask: /\b(ai|gpt|chatgpt|gemini|claude|models?|train\w*|openai|robot)\b/g },
  { line: "w-kept", say: "Other readers can’t see them. We run the storage, so we could open it.", ask: /\b(who sees|sees?|privacy|private|safe|secure|security|stor(e|ed|age)|kept|keep my (books?|files?|stuff)|spy\w*|steal\w*|servers?|cloud|devices?)\b/g },
  { line: "w-hands", say: "Yes. It answers out loud, then listens again, so your hands stay free.", ask: /\b(handsfree|hands?|voice chat|talk\w*|speak\w*|listens?|listening|cook\w*|walk\w*|dishes|gym|microphone|mic|conversation|ask)\b/g },
  { line: "w-place", say: "Yes, in every book. Say which one, and it reads on from there.", ask: /\b(place|bookmarks?|left off|half (read|finished)|juggl\w*|resume|carry on|stop and)\b/g },
  { line: "w-read", say: "It reads your books aloud and lights up each word. Your device’s own voice is free, and a natural one needs an Inworld account.", ask: /\b(reads?|reading|aloud|out loud|voices?|sound\w*|audio\w*|hear|narrat\w+|accent|listen to|what (is|does) (this|it|bookworm)|what's (this|it)|how does (it|this) work|what do you do|bookworm)\b/g },
];

export type Reply =
  | { do: "line"; line: string; say: string }
  | { do: "read" } | { do: "stop" } | { do: "start" }
  | { do: "page"; page: number }
  | { do: "book"; book: string } | { do: "shelf" } | { do: "save" }
  | { do: "hello"; say: string } | { do: "none"; say: string };

/** The five on the desk, by what people call them. */
const BOOKS: [string, RegExp][] = [
  ["walden", /\b(walden|walton|waldon|thoreau)\b/], ["frankenstein", /\b(frankenstein\w*|shelley|monster|creature)\b/], ["pride", /\b(pride|prejudice|austen)\b/],
  ["war", /\b(art of war|sun tzu)\b/], ["meditations", /\b(meditations?|marcus|aurelius)\b/],
];

const NUMBERS = ["one", "two", "three", "four", "five", "six", "seven", "eight"];

export function answer(question: string): Reply {
  const q = ` ${question.toLowerCase().replace(/[^\p{L}\p{N}'’$ ]+/gu, " ").replace(/\s+/g, " ").trim()} `.replace(/hands? free/g, "handsfree");
  if (/^ (stop|quiet|be quiet|shush|pause|shut up|enough) $/.test(q)) return { do: "stop" };
  if (/^ (please )?(read|read (it|this|on|aloud|out loud)|(can you )?read (to|for) me|read me (this|the) page|keep reading|carry on|go on)( please)? $/.test(q)) return { do: "read" };
  if (/^ (ok |okay |please |let's |lets )*(start|start free|sign (me )?up|make (me )?an account|get started|i'?m in|try it)( please| now)? $/.test(q)) return { do: "start" };
  const page = /^ (?:go to |open |turn to |show me )?page (\d|one|two|three|four|five|six|seven|eight) $/.exec(q)?.[1];
  if (page) { const n = Number(page) || NUMBERS.indexOf(page) + 1; if (n >= 1 && n <= 8) return { do: "page", page: n }; }
  if (/^ (hi|hello|hey|hiya|yo|good (morning|evening|afternoon))( there| worm| bookworm)? $/.test(q)) return { do: "hello", say: "Hello! Say “back to Walden”, or ask me what it costs." };
  if (/ (driv\w+|cars?|motorbike|truck) /.test(q)) return { do: "none", say: "Nobody has tested me in a car, so please keep your mind on the road. I’m good company for the dishes." };
  if (/^ (please |ok |okay )?(save|keep|note|remember) (that|this|it|both)( down)?( please| (in|to) my note\w*)? $/.test(q)) return { do: "save" };
  if (/ (alone|lonely|solitude|loneliness) /.test(q) || / (disagree\w*|argue) /.test(q)) return { do: "shelf" };
  const named = BOOKS.filter(([, re]) => re.test(q));
  if (named.length === 1) return { do: "book", book: named[0][0] };
  let best: Line | null = null, top = 0;
  for (const l of LINES) { const n = new Set(q.match(l.ask)).size; if (n > top) { best = l; top = n; } }
  return best ? { do: "line", line: best.line, say: best.say } : { do: "none", say: "I looked on all eight pages and it isn’t here, so I won’t guess." };
}
