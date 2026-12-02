// src/server.js
import http from "node:http";
import fs from "node:fs/promises";
import path from "node:path";
import { runAgentTurn } from "./agent.js";
import { compactMessages, SUMMARY_PREFIX } from "./compaction.js";
import { buildSystemPrompt } from "./context.js";
import { readMemories } from "./memory.js";
import { listSkills } from "./skills.js";
import {
  createSession,
  listSessions,
  loadSession,
  saveSession,
} from "./sessions.js";

const PORT = Number(process.env.PORT || 3000);
const PUBLIC_HTML = path.resolve(process.cwd(), "public/index.html");

function sendJson(res, status, data) {
  res.writeHead(status, { "Content-Type": "application/json" });
  res.end(JSON.stringify(data));
}

async function readJsonBody(req) {
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  const raw = Buffer.concat(chunks).toString("utf8").trim();
  return raw ? JSON.parse(raw) : {};
}

function toDisplayEntries(messages) {
  const entries = [];
  const pendingTools = new Map();
  for (const msg of messages.slice(1)) {
    if (msg.role === "system" && msg.content?.startsWith(SUMMARY_PREFIX)) {
      entries.push({ kind: "summary", content: msg.content });
    } else if (msg.role === "user") {
      entries.push({ kind: "user", content: msg.content });
    } else if (msg.role === "assistant" && msg.tool_calls?.length) {
      for (const call of msg.tool_calls) {
        const entry = {
          kind: "tool",
          name: call.function.name,
          args: call.function.arguments || "{}",
          output: "",
        };
        pendingTools.set(call.id, entry);
        entries.push(entry);
      }
    } else if (msg.role === "tool" && pendingTools.has(msg.tool_call_id)) {
      pendingTools.get(msg.tool_call_id).output = msg.content || "";
    } else if (msg.role === "assistant" && msg.content) {
      entries.push({ kind: "assistant", content: msg.content });
    }
  }
  return entries;
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://127.0.0.1:${PORT}`);

  if (req.method === "GET" && url.pathname === "/") {
    const html = await fs.readFile(PUBLIC_HTML, "utf8");
    res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
    return res.end(html);
  }

  if (req.method === "GET" && url.pathname === "/api/state") {
    const [memories, skills] = await Promise.all([readMemories(), listSkills()]);
    return sendJson(res, 200, { memories, skills });
  }

  if (req.method === "GET" && url.pathname === "/api/sessions") {
    let sessions = await listSessions();
    if (!sessions.length) {
      await createSession();
      sessions = await listSessions();
    }
    return sendJson(res, 200, { sessions });
  }

  if (req.method === "POST" && url.pathname === "/api/sessions") {
    const session = await createSession();
    return sendJson(res, 201, {
      session: { id: session.id, title: session.title, entries: [] },
    });
  }

  if (req.method === "GET" && url.pathname.startsWith("/api/sessions/")) {
    const id = url.pathname.slice("/api/sessions/".length);
    const session = await loadSession(id);
    return sendJson(res, 200, {
      session: {
        id: session.id,
        title: session.title,
        loadedSkills: session.loadedSkills,
        entries: toDisplayEntries(session.messages),
      },
    });
  }

  if (req.method === "POST" && url.pathname === "/api/reset") {
    const body = await readJsonBody(req);
    const session = await loadSession(body.sessionId || "default");
    session.title = "New Session";
    session.messages = [await buildSystemPrompt()];
    session.loadedSkills = [];
    const saved = await saveSession(session);
    return sendJson(res, 200, { ok: true, sessionId: saved.id });
  }

  if (req.method === "POST" && url.pathname === "/api/chat") {
    const body = await readJsonBody(req);
    const message = String(body.message || "").trim();
    if (!message) return sendJson(res, 400, { error: "Message is required" });

    const session = await loadSession(body.sessionId || "default");
    session.messages[0] = await buildSystemPrompt();
    session.messages.push({ role: "user", content: message });
    const steps = [];
    const loadedSet = new Set(session.loadedSkills || []);

    try {
      const reply = await runAgentTurn({
        messages: session.messages,
        onEvent: (ev) => {
          if (ev.type === "tool_start") {
            steps.push({ name: ev.name, args: ev.args, output: "" });
            if (ev.name === "load_skill") {
              try {
                const { name } = JSON.parse(ev.args || "{}");
                if (name) loadedSet.add(String(name).trim());
              } catch {}
            }
          } else if (ev.type === "tool_end" && steps.length > 0) {
            steps[steps.length - 1].output = ev.output;
          }
        },
      });
      session.messages = await compactMessages(session.messages);
      session.messages[0] = await buildSystemPrompt();
      session.loadedSkills = [...loadedSet];
      const saved = await saveSession(session);
      const [memories, skills, sessions] = await Promise.all([
        readMemories(),
        listSkills(),
        listSessions(),
      ]);
      return sendJson(res, 200, {
        sessionId: saved.id,
        title: saved.title,
        loadedSkills: saved.loadedSkills,
        steps,
        reply,
        memories,
        skills,
        sessions,
      });
    } catch (err) {
      return sendJson(res, 500, { error: err.message });
    }
  }

  res.writeHead(404, { "Content-Type": "text/plain" });
  res.end("Not Found");
});

server.listen(PORT, "127.0.0.1", () => {
  console.log(`Stateful Agent Studio running at http://127.0.0.1:${PORT}`);
});
