// src/server.js
import http from "node:http";
import fs from "node:fs/promises";
import path from "node:path";
import { runAgentTurn } from "./agent.js";

const PORT = Number(process.env.PORT || 3000);
const PUBLIC_HTML = path.resolve(process.cwd(), "public/index.html");

const SYSTEM_PROMPT = {
  role: "system",
  content:
    "You are a local Node.js engineering assistant served via a local web UI. Use tools whenever inspecting workspace files or checking local time.",
};

let messages = [SYSTEM_PROMPT];

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://127.0.0.1:${PORT}`);

  if (req.method === "GET" && url.pathname === "/") {
    const html = await fs.readFile(PUBLIC_HTML, "utf8");
    res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
    return res.end(html);
  }

  if (req.method === "POST" && url.pathname === "/api/reset") {
    messages = [SYSTEM_PROMPT];
    res.writeHead(200, { "Content-Type": "application/json" });
    return res.end(JSON.stringify({ ok: true }));
  }

  if (req.method === "GET" && url.pathname === "/api/chat") {
    const message = (url.searchParams.get("message") || "").trim();
    if (!message) {
      res.writeHead(400, { "Content-Type": "application/json" });
      return res.end(JSON.stringify({ error: "Message is required" }));
    }

    messages.push({ role: "user", content: message });
    const steps = [];

    try {
      const reply = await runAgentTurn({
        messages,
        onEvent: (ev) => {
          if (ev.type === "tool_start") {
            steps.push({ name: ev.name, args: ev.args, output: "" });
          } else if (ev.type === "tool_end" && steps.length > 0) {
            steps[steps.length - 1].output = ev.output;
          }
        },
      });
      res.writeHead(200, { "Content-Type": "application/json" });
      return res.end(JSON.stringify({ steps, reply }));
    } catch (err) {
      res.writeHead(500, { "Content-Type": "application/json" });
      return res.end(JSON.stringify({ error: err.message }));
    }
  }

  res.writeHead(404, { "Content-Type": "text/plain" });
  res.end("Not Found");
});

server.listen(PORT, "127.0.0.1", () => {
  console.log(`Local Agent Studio running at http://127.0.0.1:${PORT}`);
});
