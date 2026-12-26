// The built site plus a stand-in backend on http://localhost:8098, for running
// the Android app in an emulator with no account and no real model. Fixtures
// come from docs/screen-fit/browser.mjs; "the model" repeats what it heard.
//   node docs/wake-anywhere/server.mjs <built site folder>
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { answer, MIN } from "../screen-fit/browser.mjs";

const dir = path.resolve(process.argv[2]), PORT = 8098;
MIN.user_settings[0].openrouter_api_key = "sk-or-test";
MIN.user_settings[0].voice_model = "google/gemini-3.5-flash";
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".mjs": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".json": "application/json", ".png": "image/png", ".wasm": "application/wasm", ".woff2": "font/woff2" };
const cors = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "*", "access-control-expose-headers": "content-range" };

http.createServer(async (q, r) => {
  const u = new URL(q.url, `http://localhost:${PORT}`);
  if (q.method === "OPTIONS") { r.writeHead(200, cors); return r.end(); }
  let body = ""; for await (const c of q) body += c;
  if (/^\/(auth|rest|functions|storage|realtime)\/v1/.test(u.pathname)) {
    const [code, data, range] = answer(u.href, { method: q.method, headers: q.headers }, {});
    r.writeHead(code, { ...cors, "content-type": "application/json", ...(range ? { "content-range": range } : {}) });
    return r.end(q.method === "HEAD" ? "" : JSON.stringify(data));
  }
  if (u.pathname.startsWith("/or/")) {
    if (!u.pathname.endsWith("/chat/completions")) { r.writeHead(200, { ...cors, "content-type": "application/json" }); return r.end('{"data":[]}'); }
    const req = JSON.parse(body);
    const last = req.messages.filter((m) => m.role === "user").at(-1)?.content;
    const heard = (typeof last === "string" ? last : last?.map((p) => p.text ?? "").join(" ") ?? "").slice(-300);
    console.log(new Date().toISOString(), "MODEL", JSON.stringify(heard));
    const text = "The answer is a purple elephant.";
    if (!req.stream) { r.writeHead(200, { ...cors, "content-type": "application/json" }); return r.end(JSON.stringify({ choices: [{ message: { role: "assistant", content: text }, finish_reason: "stop" }] })); }
    r.writeHead(200, { ...cors, "content-type": "text/event-stream" });
    r.write(`data: ${JSON.stringify({ choices: [{ delta: { role: "assistant", content: text } }] })}\n\n`);
    r.write(`data: ${JSON.stringify({ choices: [{ delta: {}, finish_reason: "stop" }] })}\n\n`);
    return r.end("data: [DONE]\n\n");
  }
  const f = path.join(dir, path.normalize(decodeURIComponent(u.pathname)));
  const file = f.startsWith(dir) && fs.existsSync(f) && fs.statSync(f).isFile() ? f : path.join(dir, "index.html");
  const type = TYPES[path.extname(file)] ?? "application/octet-stream";
  r.writeHead(200, { "content-type": type });
  if (type === "text/javascript") return r.end(fs.readFileSync(file, "utf8").replaceAll("https://openrouter.ai", `http://localhost:${PORT}/or`));
  fs.createReadStream(file).pipe(r);
}).listen(PORT, () => console.log("ready"));
