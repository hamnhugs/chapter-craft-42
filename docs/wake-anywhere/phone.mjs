// Drives the real app in an Android emulator BY VOICE: speech goes into the
// emulator's microphone and what the phone plays is recorded (audio.py). See
// README.md for the setup.
//   node docs/wake-anywhere/phone.mjs <scenario…>    (none = all)
import { execFileSync, spawn } from "node:child_process";
import fs from "node:fs";

const SERIAL = process.env.SERIAL || "emulator-5580", ADB = process.env.ADB || "adb";
const DEV = process.env.DEV_PORT || 9444, CLIPS = process.env.CLIPS, PKG = "io.github.hamnhugs.twa";
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const adb = (...a) => execFileSync(ADB, ["-s", SERIAL, ...a], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
const sh = (c) => { try { return adb("shell", c); } catch (e) { return String(e.stdout ?? "") + String(e.stderr ?? ""); } };
const log = () => adb("logcat", "-d", "-v", "time", "HandsFree:V", "VoiceHub:V", "WebHost:V", "AudioHardening:V", "AndroidRuntime:E", "ActivityManager:W", "chromium:I", "*:S");
const AUDIO = [new URL("audio.py", import.meta.url).pathname], PY = process.env.PY || "python3";
/** Sound sent while nothing records crashes the emulator, so look first. */
const recording = () => { const last = sh(`dumpsys audio | grep -E ' rec .*pack:${PKG}' | tail -1`); return / rec (start|update) /.test(last) && / not silenced /.test(last); };
const say = (clip) => { if (!recording()) throw new Error(`nothing is recording, so "${clip}" would not be heard`); return speak(clip); };
const speak = (clip) => execFileSync(PY, [...AUDIO, "say", `${CLIPS}/${clip}.wav`]);

let failed = 0;
const check = async (name, test, ms = 15000) => {
  const t = Date.now(); let ok = false;
  while (!(ok = !!(await test())) && Date.now() - t < ms) await sleep(250);
  if (!ok) failed++;
  console.log(ok ? "ok  " : "FAIL", name, `(${((Date.now() - t) / 1000).toFixed(1)}s)`);
  return ok;
};
const note = () => sh(`dumpsys notification --noredact | grep -A60 'pkg=${PKG}' | grep -E 'android.(title|text)='`);
const awake = () => /mWakefulness=Awake/.test(sh("dumpsys power"));
const pid = () => sh(`pidof ${PKG}`).trim();
const front = () => /ResumedActivity.*twa/.test(sh("dumpsys activity activities | grep ResumedActivity"));

/** Run a line of JS in the app's page. */
export async function page(expression) {
  try {
    adb("forward", `tcp:${DEV}`, `localabstract:webview_devtools_remote_${pid()}`);
    const t = (await (await fetch(`http://127.0.0.1:${DEV}/json`)).json()).find((x) => x.type === "page");
    const ws = new WebSocket(t.webSocketDebuggerUrl); await new Promise((r, j) => { ws.onopen = r; ws.onerror = j; });
    const out = new Promise((r) => (ws.onmessage = (m) => r(JSON.parse(m.data).result)));
    ws.send(JSON.stringify({ id: 1, method: "Runtime.evaluate", params: { expression, awaitPromise: true, returnByValue: true } }));
    const r = await Promise.race([out, sleep(4000)]); ws.close();
    return r?.exceptionDetails ? `ERR ${r.exceptionDetails.exception?.description}` : r?.result?.value;
  } catch { return undefined; }
}

const UID = "00000000-0000-4000-8000-000000000001";
const b64 = (s) => Buffer.from(s).toString("base64url");
const session = { access_token: `${b64('{"alg":"HS256"}')}.${b64(JSON.stringify({ sub: UID, exp: 4e9, role: "authenticated" }))}.c2ln`, refresh_token: "r", token_type: "bearer", expires_in: 9e5, expires_at: 4e9, user: { id: UID, aud: "authenticated", role: "authenticated", email: "reader@example.com", app_metadata: {}, user_metadata: {}, created_at: "2026-01-01T00:00:00Z" } };

const open = () => sh(`am start -n ${PKG}/.MainActivity`);
/** Signed in, phrase on, listening, app on screen. */
async function ready() {
  sh("input keyevent KEYCODE_WAKEUP; wm dismiss-keyguard; dumpsys deviceidle unforce; dumpsys battery reset");
  sh(`am force-stop ${PKG}; pm grant ${PKG} android.permission.RECORD_AUDIO; pm grant ${PKG} android.permission.POST_NOTIFICATIONS; dumpsys deviceidle whitelist +${PKG}`);
  adb("reverse", "tcp:8098", "tcp:8098"); adb("logcat", "-c");
  open();
  await check("the page loads", () => page("document.readyState==='complete'"), 40000);
  await page(`localStorage.setItem("sb-localhost-auth-token", ${JSON.stringify(JSON.stringify(session))}); for (const k of ["setup_wizard_done","cc_reel_moved"]) localStorage.setItem(k,"1"); localStorage.setItem("hands_free_wake_phrase","true"); BookwormNative.postMessage('{"type":"wake-enable","enabled":true,"background":true}'); setTimeout(() => location.reload(), 300)`);
  await sleep(600);
  await check("signed in", () => page("!!document.querySelector('[data-app-header]')"), 40000);
  await check("the notification says it is listening", () => /activate hands free mode/.test(note()));
  await sleep(3500); // speech models load
}
const inSession = () => /Hands-free — /.test(note());
const opens = () => (log().match(/mic open for a turn/g) ?? []).length;
/** The mic is open now and stays open: a person would start talking. */
const turnOpens = async (label, after) => { const ok = await check(label, () => opens() > after, 25000); await sleep(400); return ok; };
const wakeAndTalk = async (label) => {
  let n = opens();
  say("wake");
  if (!(await check(`${label}: the phrase starts hands-free`, () => /Hands-free — /.test(note()), 30000))) return;
  if (!(await turnOpens(`${label}: the mic opens`, n))) return;
  n = opens();
  say("question");
  await check(`${label}: a question is answered out loud`, () => /Hands-free — speaking/.test(note()), 20000);
  await turnOpens(`${label}: and it listens again`, n);
  say("stop");
  await check(`${label}: "stop hands free" ends it, phrase back on`, () => /activate hands free mode/.test(note()), 15000);
  await sleep(4000);
};
const off = async () => { sh("input keyevent KEYCODE_SLEEP"); await check("the screen is off", () => !awake()); };

const reboot = async () => {
  await sleep(1500); // let the page's sign-in and settings reach the disk
  adb("reboot"); await sleep(4000); adb("wait-for-device");
  await check("the phone restarts", () => sh("getprop sys.boot_completed").trim() === "1", 90000);
  sh("wm dismiss-keyguard"); adb("reverse", "tcp:8098", "tcp:8098");
};

const scenarios = {
  async screenOff() { await ready(); await off(); await sleep(3000); await wakeAndTalk("screen off"); await check("the screen stayed off", () => !awake(), 500); },
  async otherApp() { await ready(); sh("am start -a android.settings.SETTINGS"); await check("another app is in front", () => !front()); await sleep(2000); await wakeAndTalk("other app in front"); },
  async closed() {
    await ready();
    sh("input keyevent KEYCODE_APP_SWITCH; sleep 2; input swipe 540 1200 540 100 150; sleep 2; input keyevent KEYCODE_HOME");
    await check("the app is swiped away", () => !/ActivityRecord\{.*twa/.test(sh("dumpsys activity activities | grep twa")));
    await off(); await sleep(3000); await wakeAndTalk("app closed, screen off");
  },
  async doze() { await ready(); await off(); sh("dumpsys battery unplug; dumpsys deviceidle force-idle"); await check("the phone is in deep sleep (Doze)", () => /IDLE/.test(sh("dumpsys deviceidle get deep"))); await sleep(4000); await wakeAndTalk("deep sleep"); sh("dumpsys deviceidle unforce; dumpsys battery reset"); },
  async pageKilled() { await ready(); await off(); sh(`su 0 sh -c 'kill -9 $(pidof com.google.android.webview:sandboxed_process0:org.chromium.content.app.SandboxedProcessService0:0) $(ps -A -o PID,NAME | grep webview:sandboxed | sed "s/^ *//" | cut -d" " -f1)'`); await sleep(3000); await check("the app survived losing its page", () => !!pid(), 1000); await wakeAndTalk("page killed for memory"); },
  // Android kills the whole app now and then, e.g. when Google Play services updates.
  async appKilled() {
    await ready(); await off(); await sleep(2000);
    const was = pid(); sh(`su 0 kill -9 ${was}`);
    await check("Android brings the app back", () => pid() && pid() !== was, 60000);
    await sleep(8000);
    if (/Tap so BookWorm can hear you/.test(note())) return void (await check("killed: it asks for one tap", () => true));
    await wakeAndTalk("app killed, back by itself");
  },
  async restart() {
    await ready(); await reboot();
    await check("restarted: it asks for one tap", () => /Tap so BookWorm can hear you/.test(note()), 40000);
    await check("and is not listening yet", () => !/HandsFreeService/.test(sh(`dumpsys activity services ${PKG}`)), 500);
  },
  async assistantRestart() {
    await ready();
    const was = sh("cmd role get-role-holders android.app.role.ASSISTANT").trim();
    sh(`cmd role add-role-holder android.app.role.ASSISTANT ${PKG}`);
    await check("BookWorm is the assistant app", () => sh("cmd role get-role-holders android.app.role.ASSISTANT").includes(PKG));
    await sleep(2000);
    try {
      await reboot();
      await check("restarted as the assistant: listening by itself", () => /activate hands free mode/.test(note()), 40000);
      await sleep(8000); await off(); await sleep(2000);
      await wakeAndTalk("restarted, app never opened");
    } finally { sh(`cmd role remove-role-holder android.app.role.ASSISTANT ${PKG}`); if (was && !was.includes(PKG)) sh(`cmd role add-role-holder android.app.role.ASSISTANT ${was}`); }
  },
  async nearMiss() { await ready(); await off(); for (const c of ["miss1", "miss2", "miss3"]) { say(c); await sleep(1500); } await check("near-miss sentences don't start it", () => !inSession(), 500); },
  async stopButton() {
    await ready(); await off();
    sh(`su 0 am startservice -n ${PKG}/.HandsFreeService -a ${PKG}.STOP_LISTENING`);
    await check("Stop on the notification stops the microphone", () => !/HandsFreeService/.test(sh(`dumpsys activity services ${PKG}`)));
    sh("input keyevent KEYCODE_WAKEUP; wm dismiss-keyguard"); open(); await sleep(2500);
    await check("and the setting agrees", async () => (await page('localStorage.getItem("hands_free_wake_phrase")')) === "false");
  },
};

const want = process.argv.slice(2);
for (const [name, run] of Object.entries(scenarios)) {
  if (want.length && !want.includes(name)) continue;
  console.log(`\n── ${name}`);
  const rec = spawn(PY, [...AUDIO, "record", `${process.env.OUT || "."}/${name}.wav`]);
  const before = failed;
  try { await run(); } catch (e) { failed++; console.log("FAIL", name, e.message); }
  rec.kill("SIGINT");
  if (failed > before) fs.writeFileSync(`${process.env.OUT || "."}/${name}.log`, log());
}
console.log(failed ? `\n${failed} failed` : "\nall ok");
process.exit(failed ? 1 : 0);
