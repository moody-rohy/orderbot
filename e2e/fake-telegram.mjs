// A stand-in for api.telegram.org, used only by the e2e tests.
// Any /bot<token>/<method> call is recorded and answered with ok:true.
// GET /calls lists what was recorded; DELETE /calls clears it.
import { createServer } from "node:http";

const port = Number(process.argv[2] ?? 3199);
let calls = [];

createServer((req, res) => {
  const send = (status, body) => {
    res.writeHead(status, { "Content-Type": "application/json" });
    res.end(JSON.stringify(body));
  };
  if (req.url === "/calls") {
    if (req.method === "DELETE") calls = [];
    return send(200, calls);
  }
  const m = /^\/bot[^/]+\/(\w+)$/.exec(req.url ?? "");
  if (!m) return send(404, { ok: false, description: "Not Found" });
  let raw = "";
  req.on("data", (c) => (raw += c));
  req.on("end", () => {
    let body = {};
    try {
      body = raw ? JSON.parse(raw) : {};
    } catch {}
    calls.push({ method: m[1], body });
    send(200, { ok: true, result: m[1] === "getMe" ? { username: "e2e_test_bot" } : true });
  });
}).listen(port, () => console.log(`fake Telegram on ${port}`));
