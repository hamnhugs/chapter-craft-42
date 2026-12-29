// Ways a spoken message used to go nowhere, in the real signed-in app.
//   npx vite build && ONLY=send node docs/chat-fixes/voice.mjs     (~30 s)
const Q = "what does the miller say to his brother";
const users = (b) => b.messages.filter((m) => m.role === "user").map((m) => (typeof m.content === "string" ? m.content : m.content.map((c) => c.text || "").join(" ")));
const last = (b) => users(b).at(-1) || "";

export default async function ({ app, check, sleep }) {
  const asked = async (a, n, ms = 9000) => { for (let t = 0; t < ms && a.asked.length < n; t += 20) await sleep(20); return a.asked.length >= n; };
  await Promise.all([
    (async () => {
      const a = await app("thinking", (b) => ({ text: "He says goodbye.", wait: /miller/.test(last(b)) && !/places/.test(last(b)) ? 7500 : 300 }), [476, 506]);
      await a.mic(); await a.listening();
      await a.ev((t) => window.__say(t), Q);
      await sleep(300); await a.shot("chat-send-now");
      check(await asked(a, 1), "a question is sent");
      await sleep(5000);
      check(await a.ev(() => !!window.__open), "the mic is still open while it thinks");
      await a.ev((t) => window.__say(t), `${Q} and list the places they visit`);
      check(await asked(a, 2, 12000) && /list the places/.test(last(a.asked[1])) && !/what does/.test(last(a.asked[1])), "what was said meanwhile is sent next, on its own");
      check(await a.ev(() => window.__said.length > 0 && window.__heardSelf === 0), "the first reply was spoken, with the mic closed");
      await a.close();
    })(),
    (async () => {
      let n = 0;
      const a = await app("dropped", () => (n++ === 0 ? { drop: true } : { text: "He says goodbye." }));
      await a.mic(); await a.listening();
      await a.tab("Library");
      const now = a.page.getByRole("button", { name: "Send now" });
      await a.ev((t) => window.__say(t), "tell me about the"); // a long wait, for the picture
      await now.waitFor(); await sleep(1200); await a.shot("strip-send-now");
      await a.ev((t) => window.__say(t), Q);
      const at = Date.now(); await now.click();
      check(await asked(a, 1) && Date.now() - at < 1200, "Send now does not wait for the pause");
      check(await asked(a, 2) && last(a.asked[1]).includes(Q), "a request lost with the connection is sent again");
      check(await a.until(() => window.__said.some((t) => /goodbye/.test(t))), "and its answer is spoken");
      await a.close();
    })(),
    (async () => {
      const a = await app("hidden", () => ({ text: "He says goodbye." }));
      await a.mic(); await a.listening();
      await a.ev((t) => {
        window.__say(t);
        Object.defineProperty(document, "hidden", { value: true, configurable: true });
        document.dispatchEvent(new Event("visibilitychange"));
      }, Q);
      check(await asked(a, 1, 1500), "a question is sent when the page is hidden before the pause is over");
      await a.ev(() => { Object.defineProperty(document, "hidden", { value: false, configurable: true }); document.dispatchEvent(new Event("visibilitychange")); });
      check(await a.listening(9000), "the mic opens again on return");
      await a.ev((t) => window.__say(t), "tell me about the"); await sleep(100);
      await a.page.locator('[aria-label^="Stop hands-free"]:visible').first().click();
      check(await a.page.getByText("This was not sent").waitFor({ timeout: 3000 }).then(() => true, () => false), "switched off mid-sentence: the words are offered");
      await sleep(700); await a.shot("leftover");
      await a.close();
    })(),
  ]);
}
