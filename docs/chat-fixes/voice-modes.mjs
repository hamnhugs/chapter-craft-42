// Part two of voice.mjs: switching modes by asking. Run that file.
import { launchModel } from "./voice-model.mjs";
export default async function modes({ app, check, sleep }) {
  const on = "Hands-free is on.";
  { // Typed, plain: no model at all.
    const a = await app("typed", () => ({ text: "Frogs are green." }));
    await a.type("Switch to hands-free mode");
    check(await a.listening(), "typed: hands-free starts");
    check((await a.ev(() => window.__said)).join("|") === on && a.asked.length === 0, "typed: says so aloud, asks no model");
    check(await a.ev(() => window.__heardSelf) === 0, "typed: the mic was shut while it spoke");
    await a.ev(() => window.__say("what colour are frogs"));
    check(await a.until(() => window.__said.includes("Frogs are green."), 6000), "then a spoken question is answered aloud");
    await a.shot("chat-hands-free");
    await a.listening();
    await a.ev(() => window.__say("quick mode"));
    check(await a.until(() => window.__said.includes("Okay. Quick.") && localStorage.getItem("hands_free_patience") === "quick"), "spoken: quick mode");
    await a.listening();
    await a.type("hands free mode off");
    check(!(await a.on()) && await a.until(() => !window.__open), "typed: hands-free off closes the mic");
    check(a.asked.length === 1, "only the real question reached the model");
    await a.close();
  }
  { // Looser words: the model calls the tool, seconds after the keypress.
    const a = await app("tool", launchModel({ hands_free: true }, "You're hands-free now."));
    await a.type("I'd rather talk to you while I do the dishes");
    check(await a.until(() => window.__said.includes("You're hands-free now."), 10000), "by the model: the reply is spoken");
    check(await a.listening(), "by the model: then it listens");
    check(await a.ev(() => window.__heardSelf) === 0, "by the model: the mic was shut while it spoke");
    const told = JSON.stringify(a.asked.at(-1)?.messages.at(-1) ?? "");
    check(/on, listening after this reply/.test(told), "by the model: told the real state");
    await a.tab("Library");
    check(await a.listening(), "still on in another tab");
    await a.page.getByRole("button", { name: /^When I pause/ }).click();
    await a.shot("strip");
    check(await a.ev(() => localStorage.getItem("hands_free_patience")) === "patient", "the row changes the pause setting");
    await a.close();
  }
  { // Out again by the model, mid-session, from another tab.
    const a = await app("out", launchModel({ hands_free: false }, "Okay, bye for now."));
    await a.mic(); await a.listening();
    await a.tab("Library"); await a.listening();
    await a.ev(() => window.__say("hang on there is someone at the door"));
    check(await a.until(() => window.__said.includes("Okay, bye for now."), 12000), "out: the goodbye is heard");
    await sleep(1800);
    check(!(await a.ev(() => !!window.__open)) && !(await a.page.locator("[data-hands-free-strip]").count()), "out: and the mic is shut");
    await a.close();
  }
  for (const typed of [true, false]) { // The browser says no.
    const a = await app("refused", launchModel({ hands_free: true }, "Your browser wants a tap. Press Start."));
    await a.ev(() => { window.__deny = true; });
    await a.type(typed ? "hands free mode" : "I'd rather talk to you while I do the dishes");
    const start = a.page.getByRole("button", { name: "Start", exact: true });
    await start.waitFor({ timeout: 10000 }).catch(() => {});
    await sleep(700);
    const how = typed ? "refused (typed)" : "refused (model)";
    check(!(await a.on()) && !(await a.ev(() => window.__said)).includes(on), `${how}: does not claim to be on`);
    if (!typed) check(/NOT on/.test(JSON.stringify(a.asked.at(-1).messages.at(-1))), `${how}: the model is told`);
    await a.shot(typed ? "refused" : "refused-model");
    await a.ev(() => { window.__deny = false; });
    await start.click({ timeout: 3000 }).catch(() => {});
    check(await a.listening() && await a.on(), `${how}: one tap on Start and it listens`);
    await a.close();
  }
  { // The other switches really move.
    const a = await app("switches", launchModel({ read_aloud: true, off_the_record: true, when_i_pause: "patient", interrupt_by_talking: false, reply_sentences: 3, hands_free_speed: 1.3, theme: "aurora", deep_research: true }, "Done."), [390, 844]);
    await a.type("read to me, shorter, and keep this off the record");
    await a.page.getByText("Done.", { exact: true }).first().waitFor({ timeout: 12000 });
    const told = JSON.parse(a.asked.at(-1).messages.at(-1).content.replace(/^[^{]*/, "").replace(/[^}]*$/, ""));
    check(told.ok === true && told.modes.theme === "aurora" && told.modes.off_the_record === true && told.modes.reply_sentences === 3 && told.modes.deep_research === true, `switches: read back ${JSON.stringify(told.not_changed ?? "all as asked")}`);
    await sleep(900);
    check(a.db.user_settings[0].auto_read_replies === true && a.db.user_settings[0].is_recording_mode === false && a.db.user_settings[0].max_reply_sentences === 3, "switches: saved to the account");
    check(/Off the record/.test(await a.box.getAttribute("placeholder") ?? ""), "switches: Chat shows it at once");
    await a.shot("switches"); await a.close();
  }
}
