// Every word the walkthrough shows, in one place, so a test can hold it to a
// reading level a nine-year-old manages (src/test/setupWalkthrough.test.ts).
// Short words, one idea to a sentence, no jargon: not "API key", "model",
// "tokens" or "provider". The rule applies to anything added here.

export const SETUP = {
  // Two ways to start, each its own walkthrough (docs/walkthrough/README.md).
  start: {
    title: "Hi! I'm Bookworm.",
    body: "I read books with you. How do you want to start?",
    simple: { label: "Simple", line: "It's free. I set it all up." },
    advanced: { label: "Advanced", line: "Use your own key and pick my brain." },
    full: "Full for today. Try Advanced.",
    failed: "I could not wake up. Please try again.",
    change: "You can change this in Settings.",
    back: "Go back",
  },
  connect: {
    title: "Hi! I'm Bookworm.",
    body: "First, wake me up. You can start for free.",
    spentTitle: "You asked all your free questions!",
    spent: "Do you want to go on? Sign in one more time. It is free to start.",
    go: "Wake me up",
    waitTitle: "Look for the new window.",
    waitSteps: ["Sign in there.", "Press Authorize.", "Come back here. I do the rest."],
    again: "Open it again",
    other: "Other ways",
    haveKey: "Do you have a key? Paste it here.",
    keyBad: "That key did not work. Copy all of it and try again.",
    keyUse: "Use it",
    vercel: "Want to pay one dollar at a time? Use Vercel.",
    vercelGo: "Get a Vercel key",
    nvidia: "No key? You can get a free one from NVIDIA.",
    nvidiaGo: "Get a free key",
  },
  brain: {
    title: "Pick my brain.",
    body: "Tap one. You can change it any time.",
    loading: "Finding the best ones for today…",
    lost: "I can't get the list. Are you online?",
    retry: "Try again",
    free: { label: "Free", line: "Costs $0. Has a daily limit." },
    value: { label: "Best deal" },
    smart: { label: "Smartest" },
    badge: "Good first pick",
    all: "See them all",
    freeNote: "Free ones may keep what you type.",
    waking: "Waking up…",
    slow: "Still waking up. Hang on…",
    moneyTitle: "This one costs money.",
    moneyBody: "Add a few dollars. Then come back. I will see it and go on.",
    /** The Play Store version may not send people off to pay. */
    moneyStore: "Your account has no money in it. The free one works now.",
    addMoney: "Add money",
    useFree: "Use a free one",
    failed: "That one did not wake up. Try another.",
    freeBusy: "The free ones are busy. Try again soon, or pick another.",
    badKey: "Your sign-in did not work. Please do it again.",
  },
  book: {
    hello: "Hi! I'm awake.",
    title: "What shall we read?",
    pick: { label: "My own book", line: "Pick a file you have." },
    sample: { label: "A tiny story", line: "I have one here for you." },
    chat: "No book. Just chat.",
    reading: "I'm reading your book…",
    readingLine: "Hang on. I will take you to it.",
    failed: "That book did not work. Try another.",
  },
  starters: { withBook: "Tap a question to ask me.", noBook: "Tap one to start." },
  listen: "Read to me",
  quiet: "Stop reading",
} as const;

export const BOOK_QUESTIONS = ["What is this book about?", "Tell me the best part.", "Teach me one thing from it."];
export const CHAT_QUESTIONS = ["What can you do?", "Teach me one fun fact.", "Help me pick a book."];

/** The story for people with no book to hand. Three of Aesop's fables (public
 *  domain), told here in our own short words. */
export const SAMPLE = {
  title: "Three Tiny Tales",
  note: "Three old fables by Aesop, told in short words.",
  questions: ["Why did the lion let the mouse go?", "How did the crow get a drink?", "What can I learn from these tales?"],
  content: `# The Lion and the Mouse

A lion lay asleep in the shade. A little mouse ran over his nose and woke him up. The lion put his big paw on her.

"Please let me go," said the mouse. "One day I will help you."

The lion laughed. How could a mouse help a lion? But he was in a good mood, so he let her go.

The next week, the lion walked into a net. Hunters had put it there. He pulled and he roared, but he could not get out.

The mouse heard him. She ran to the net and began to chew the ropes. She chewed one, then the next, until the lion was free.

"You laughed at me," said the mouse. "Now you know. Even a small friend can be a big help."

# The Crow and the Jug

It had not rained for weeks. A thirsty crow found a tall jug with a little water at the bottom. She put in her beak, but she could not reach.

She tried to push the jug over. It was too heavy.

Then she saw some small stones. She dropped one into the jug. The water came up a tiny bit. She dropped in one more, and one more.

Stone by stone, the water rose. At last it came to the top, and the crow had a long, cool drink.

Think first. A little at a time can get you there.

# The Hare and the Tortoise

A hare made fun of a tortoise. "You are so slow," he said. "Do you ever get anywhere?"

"I do," said the tortoise. "Let's race, and you will see."

The hare ran off so fast that he was soon out of sight. He was sure he would win. He lay down in the grass for a nap.

The tortoise did not stop. Step by step, she walked on. She walked right past the hare as he slept.

When the hare woke up, he ran as fast as he could. He was too late. The tortoise was at the end, and she had won.

Slow and steady wins the race.
`,
} as const;

// ── Reading level ──────────────────────────────────────────────────────────

const syllables = (word: string): number => {
  const w = word.toLowerCase().replace(/[^a-z]/g, "");
  if (w.length <= 3) return w ? 1 : 0;
  const n = w.replace(/(?:[^laeiouy]es|[^laeiouytd]ed|[^laeiouy]e)$/, "").match(/[aeiouy]{1,2}/g)?.length ?? 1;
  return Math.max(1, n);
};

/** Flesch–Kincaid grade: roughly the US school year that can read it. */
export function gradeLevel(text: string): number {
  const sentences = text.split(/[.!?…]+(?:\s|$)/).filter((s) => /[a-z]/i.test(s)).length || 1;
  const words = text.split(/\s+/).filter((w) => /[a-z]/i.test(w));
  if (!words.length) return 0;
  return 0.39 * (words.length / sentences) + 11.8 * (words.reduce((n, w) => n + syllables(w), 0) / words.length) - 15.59;
}
