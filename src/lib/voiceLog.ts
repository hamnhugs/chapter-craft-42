// What hands-free did, for the next time a message does not send.
//
// The failures that matter happen on a phone, with nobody watching the console.
// The last events are kept on this device, never sent anywhere, and never with
// the words themselves, only how many there were. Settings > Voice copies them.

const KEY = "cc-voice-log";
const MAX = 120;

export function voiceLog(what: string, detail = "", words = ""): void {
  try {
    const lines: string[] = JSON.parse(localStorage.getItem(KEY) || "[]");
    const n = words ? words.split(/\s+/).length : 0;
    lines.push([new Date().toISOString(), what, detail, n ? `${n} word${n === 1 ? "" : "s"}` : ""].filter(Boolean).join(" | "));
    localStorage.setItem(KEY, JSON.stringify(lines.slice(-MAX)));
  } catch { /* storage blocked: no log */ }
}

export function readVoiceLog(): string {
  let lines: string[] = [];
  try { lines = JSON.parse(localStorage.getItem(KEY) || "[]"); } catch { /* unreadable */ }
  const mode = matchMedia?.("(display-mode: standalone)").matches ? "installed" : "browser";
  return [`Hands-free log | ${mode}`, navigator.userAgent, ...lines].join("\n");
}
