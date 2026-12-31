// The little book on the front page. Prepared answers: it costs nothing, needs
// no account, and says so. Plain DOM, because the app isn't loaded here.

interface Tale { page: number; answer: string; before: string; lit: string; after: string }
const TALES: Tale[] = [
  {
    page: 1,
    answer: "She said, “One day I will help you.” He laughed at that, but he was in a good mood, so he let her go.",
    before: "A lion lay asleep in the shade. A little mouse ran over his nose and woke him up. ",
    lit: "“Please let me go,” said the mouse. “One day I will help you.” The lion laughed. How could a mouse help a lion? But he was in a good mood, so he let her go.",
    after: " The next week, the lion walked into a net.",
  },
  {
    page: 2,
    answer: "She dropped small stones into the jug, one by one, until the water came up to the top.",
    before: "She tried to push the jug over. It was too heavy. Then she saw some small stones. ",
    lit: "She dropped one into the jug. The water came up a tiny bit. She dropped in one more, and one more. Stone by stone, the water rose.",
    after: " At last it came to the top, and the crow had a long, cool drink.",
  },
  {
    page: 3,
    answer: "The tortoise won. She kept walking and never stopped, while the hare was asleep in the grass.",
    before: "He was sure he would win. He lay down in the grass for a nap. ",
    lit: "The tortoise did not stop. Step by step, she walked on. She walked right past the hare as he slept.",
    after: " When the hare woke up, he ran as fast as he could. He was too late.",
  },
];

export function startDemo(): void {
  const demo = document.getElementById("fd-demo");
  const answer = document.getElementById("fd-answer"), num = document.getElementById("fd-num"), text = document.getElementById("fd-text");
  const hear = document.getElementById("fd-hear") as HTMLButtonElement | null;
  if (!demo || !answer || !num || !text || !hear) return;
  const buttons = [...demo.querySelectorAll<HTMLButtonElement>("[data-ask]")];
  let now = 0;
  const speech = window.speechSynthesis;
  const quiet = () => { speech?.cancel(); hear.textContent = "Hear it"; };

  const show = (i: number) => {
    const t = TALES[i];
    now = i;
    quiet();
    buttons.forEach((b, n) => b.setAttribute("aria-pressed", String(n === i)));
    answer.textContent = t.answer;
    num.textContent = String(t.page);
    const lit = document.createElement("mark");
    lit.textContent = t.lit;
    text.replaceChildren(t.before, lit, t.after);
    // Off and on again, so the same moment plays for every question.
    demo.removeAttribute("data-new");
    void demo.offsetWidth;
    demo.setAttribute("data-new", "");
  };
  buttons.forEach((b, i) => { b.setAttribute("aria-pressed", String(i === 0)); b.addEventListener("click", () => show(i)); });
  // Once by itself, so a glance shows what it does.
  demo.setAttribute("data-new", "");

  if (speech && typeof SpeechSynthesisUtterance !== "undefined") {
    hear.hidden = false;
    hear.addEventListener("click", () => {
      if (speech.speaking) { quiet(); return; }
      const u = new SpeechSynthesisUtterance(TALES[now].answer);
      u.lang = "en-US";
      u.onend = u.onerror = () => { hear.textContent = "Hear it"; };
      hear.textContent = "Stop";
      speech.speak(u);
    });
    window.addEventListener("pagehide", () => speech.cancel());
  }
}
export const stopDemo = () => window.speechSynthesis?.cancel();
