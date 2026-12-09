// src/server.js
import http from "node:http";
import fs from "node:fs/promises";
import path from "node:path";
import crypto from "node:crypto";
import { runAgentTurn } from "./agent.js";
import { compactMessages, SUMMARY_PREFIX } from "./compaction.js";
import { buildSystemPrompt } from "./context.js";
import { readMemories } from "./memory.js";
import { readRagIndex } from "./rag.js";
import { listSkills } from "./skills.js";
import {
  createSession,
  listSessions,
  loadSession,
  saveSession,
} from "./sessions.js";

const PORT = Number(process.env.PORT || 3000);
const PUBLIC_HTML = path.resolve(process.cwd(), "public/index.html");
const activeRuns = new Map();
// approvalId -> resolve() for approvals paused mid-stream, waiting on a browser click.
const pendingApprovals = new Map();

function writeSse(res, event, data) {
  if (res.writableEnded) return;
  res.write(`event: ${event}\n`);
  res.write(`data: ${JSON.stringify(data)}\n\n`);
}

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

// Build the user turn for a chat request. With no attachments this stays a
// plain string; when the browser sends attached images we emit a multimodal
// content array — one text part plus an image_url part per Base64 data URL —
// so the model receives text and images together on the very next call.
function buildUserContent(message, images) {
  const urls = Array.isArray(images)
    ? images.map((u) => String(u || "").trim()).filter((u) => u.startsWith("data:image/"))
    : [];
  if (!urls.length) return message;
  return [
    { type: "text", text: message },
    ...urls.map((url) => ({ type: "image_url", image_url: { url } })),
  ];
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

function extractSources(steps) {
  const seen = new Map();
  for (const step of steps) {
    if (step.name === "search_knowledge") {
      try {
        const hits = JSON.parse(step.output || "[]");
        for (const h of hits) {
          const key = `${h.source}#L${h.startLine}-${h.endLine}`;
          seen.set(key, {
            id: key,
            source: h.source,
            kind: "rag",
            range: `L${h.startLine}-${h.endLine}`,
            score: h.score,
            snippet: h.text || "",
          });
        }
      } catch {}
    } else if (step.name === "search_files" && step.output) {
      const firstLine = step.output.split("\n")[0] || "";
      const file = firstLine.split(":")[0];
      if (file && !firstLine.startsWith("(")) {
        seen.set(file, {
          id: file,
          source: file,
          kind: "lexical",
          range: "lines",
          score: null,
          snippet: step.output.slice(0, 600),
        });
      }
    } else if (step.name === "fetch_url" && step.output?.startsWith("[Source: ")) {
      const endBracket = step.output.indexOf("]");
      const url = step.output.slice(9, endBracket);
      const body = step.output.slice(endBracket + 2).trim();
      seen.set(url, {
        id: url,
        source: url,
        kind: "web",
        range: "live",
        score: null,
        snippet: body.slice(0, 600),
      });
    } else if (step.name === "read_file" && step.output) {
      try {
        const { path: rel } = JSON.parse(step.args || "{}");
        if (rel) {
          seen.set(rel, {
            id: rel,
            source: rel,
            kind: "file",
            range: "file",
            score: null,
            snippet: step.output.slice(0, 600),
          });
        }
      } catch {}
    }
  }
  return [...seen.values()];
}

async function getRagStats() {
  const idx = await readRagIndex();
  return idx
    ? { ready: true, chunkCount: idx.chunkCount, model: idx.model }
    : { ready: false, chunkCount: 0, model: "" };
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://127.0.0.1:${PORT}`);

  if (req.method === "GET" && url.pathname === "/") {
    const html = await fs.readFile(PUBLIC_HTML, "utf8");
    res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
    return res.end(html);
  }

  if (req.method === "GET" && url.pathname === "/api/state") {
    const [memories, skills, ragStats] = await Promise.all([
      readMemories(),
      listSkills(),
      getRagStats(),
    ]);
    return sendJson(res, 200, { memories, skills, ragStats });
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
      session: { id: session.id, title: session.title, entries: [], sources: [] },
    });
  }

  if (req.method === "GET" && url.pathname.startsWith("/api/sessions/")) {
    const id = url.pathname.slice("/api/sessions/".length);
    const session = await loadSession(id);
    const entries = toDisplayEntries(session.messages);
    const sources = extractSources(entries.filter((e) => e.kind === "tool"));
    return sendJson(res, 200, {
      session: {
        id: session.id,
        title: session.title,
        loadedSkills: session.loadedSkills,
        entries,
        sources,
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

  if (req.method === "POST" && url.pathname === "/api/chat/cancel") {
    const body = await readJsonBody(req);
    const controller = activeRuns.get(body.sessionId || "default");
    if (controller) controller.abort();
    return sendJson(res, 200, { cancelled: Boolean(controller) });
  }

  if (req.method === "POST" && url.pathname === "/api/approve") {
    const body = await readJsonBody(req);
    const resolve = pendingApprovals.get(body.approvalId);
    if (!resolve) {
      return sendJson(res, 404, { error: "Approval not found or already resolved" });
    }
    pendingApprovals.delete(body.approvalId);
    resolve({ approved: Boolean(body.approved), feedback: String(body.feedback || "") });
    return sendJson(res, 200, { ok: true });
  }

  if (req.method === "POST" && url.pathname === "/api/chat/stream") {
    const body = await readJsonBody(req);
    const message = String(body.message || "").trim();
    if (!message) return sendJson(res, 400, { error: "Message is required" });

    const session = await loadSession(body.sessionId || "default");
    session.messages[0] = await buildSystemPrompt();
    session.messages.push({ role: "user", content: buildUserContent(message, body.images) });
    const loadedSet = new Set(session.loadedSkills || []);

    res.writeHead(200, {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache",
      Connection: "keep-alive",
    });

    const controller = new AbortController();
    activeRuns.set(session.id, controller);
    req.on("close", () => controller.abort());

    try {
      const reply = await runAgentTurn({
        messages: session.messages,
        signal: controller.signal,
        // Bridge the agent loop to the browser: emit an approval card over the
        // open SSE stream and await the user's decision from /api/approve.
        onApproval: ({ name, args, preview }) => {
          const approvalId = crypto.randomUUID();
          return new Promise((resolve) => {
            pendingApprovals.set(approvalId, resolve);
            writeSse(res, "approval_required", { approvalId, name, args, preview });
            // If the run is cancelled while a card is open, settle the promise
            // so the loop unwinds instead of leaking a pending entry.
            controller.signal.addEventListener(
              "abort",
              () => {
                if (pendingApprovals.delete(approvalId)) {
                  resolve({ approved: false, feedback: "Run cancelled" });
                }
              },
              { once: true }
            );
          });
        },
        onEvent: (ev) => {
          if (ev.type === "tool_start" && ev.name === "load_skill") {
            try {
              const { name } = JSON.parse(ev.args || "{}");
              if (name) loadedSet.add(String(name).trim());
            } catch {}
          }
          writeSse(res, ev.type, ev);
        },
      });
      session.messages = await compactMessages(session.messages);
      session.messages[0] = await buildSystemPrompt();
      session.loadedSkills = [...loadedSet];
      const saved = await saveSession(session);
      const entries = toDisplayEntries(session.messages);
      const sources = extractSources(entries.filter((e) => e.kind === "tool"));
      const [memories, skills, sessions, ragStats] = await Promise.all([
        readMemories(),
        listSkills(),
        listSessions(),
        getRagStats(),
      ]);
      writeSse(res, "complete", {
        sessionId: saved.id,
        title: saved.title,
        loadedSkills: saved.loadedSkills,
        reply,
        sources,
        ragStats,
        memories,
        skills,
        sessions,
      });
    } catch (err) {
      if (err.name === "AbortError" || controller.signal.aborted) {
        writeSse(res, "aborted", { message: "Run cancelled by user." });
      } else {
        writeSse(res, "error", { error: err.message });
      }
    } finally {
      activeRuns.delete(session.id);
      if (!res.writableEnded) res.end();
    }
    return;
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
      const entries = toDisplayEntries(session.messages);
      const sources = extractSources(entries.filter((e) => e.kind === "tool"));
      const [memories, skills, sessions, ragStats] = await Promise.all([
        readMemories(),
        listSkills(),
        listSessions(),
        getRagStats(),
      ]);
      return sendJson(res, 200, {
        sessionId: saved.id,
        title: saved.title,
        loadedSkills: saved.loadedSkills,
        steps,
        reply,
        sources,
        ragStats,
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
  console.log(`Cited Knowledge Studio running at http://127.0.0.1:${PORT}`);
});
