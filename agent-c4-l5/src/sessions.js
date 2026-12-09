// src/sessions.js
import fs from "node:fs/promises";
import path from "node:path";
import { buildSystemPrompt } from "./context.js";

export const SESSIONS_DIR = path.resolve(process.cwd(), ".agent/sessions");

export function sanitizeSessionId(rawId) {
  const cleaned = String(rawId || "").replace(/[^a-zA-Z0-9_-]/g, "");
  return cleaned || "default";
}

export function sessionPath(sessionId) {
  return path.join(SESSIONS_DIR, `${sanitizeSessionId(sessionId)}.json`);
}

function deriveTitle(messages) {
  const firstUser = messages.find((m) => m.role === "user" && m.content);
  if (!firstUser) return "New Session";
  // A vision turn carries a multimodal content array (text part + image_url
  // parts), so the title must come from its text part, not the raw content.
  const raw = Array.isArray(firstUser.content)
    ? firstUser.content.find((p) => p.type === "text")?.text ?? ""
    : firstUser.content;
  const text = String(raw).trim().replace(/\s+/g, " ");
  return text.length <= 42 ? text : `${text.slice(0, 39)}...`;
}

export async function saveSession(session) {
  await fs.mkdir(SESSIONS_DIR, { recursive: true });
  const updated = {
    id: sanitizeSessionId(session.id),
    title:
      session.title && session.title !== "New Session"
        ? session.title
        : deriveTitle(session.messages || []),
    updatedAt: new Date().toISOString(),
    messages: session.messages || [],
    loadedSkills: session.loadedSkills || [],
  };
  const file = sessionPath(updated.id);
  await fs.writeFile(file, JSON.stringify(updated, null, 2) + "\n", "utf8");
  return updated;
}

export async function createSession(id = `s_${Date.now().toString(36)}`) {
  const session = {
    id: sanitizeSessionId(id),
    title: "New Session",
    messages: [await buildSystemPrompt()],
    loadedSkills: [],
  };
  return saveSession(session);
}

export async function loadSession(id) {
  const safeId = sanitizeSessionId(id);
  try {
    const raw = await fs.readFile(sessionPath(safeId), "utf8");
    const parsed = JSON.parse(raw);
    const msgs = Array.isArray(parsed.messages) ? parsed.messages : [];
    msgs[0] = await buildSystemPrompt();
    return {
      id: safeId,
      title: parsed.title || deriveTitle(msgs),
      updatedAt: parsed.updatedAt || new Date().toISOString(),
      messages: msgs,
      loadedSkills: Array.isArray(parsed.loadedSkills)
        ? parsed.loadedSkills
        : [],
    };
  } catch (err) {
    if (err.code === "ENOENT") return createSession(safeId);
    throw err;
  }
}

export async function listSessions() {
  try {
    const files = await fs.readdir(SESSIONS_DIR);
    const items = [];
    for (const file of files) {
      if (!file.endsWith(".json")) continue;
      const raw = await fs.readFile(path.join(SESSIONS_DIR, file), "utf8");
      const data = JSON.parse(raw);
      const turns = (data.messages || []).filter(
        (m) => m.role === "user"
      ).length;
      items.push({
        id: data.id || file.replace(/\.json$/, ""),
        title: data.title || "New Session",
        updatedAt: data.updatedAt || "",
        turns,
        loadedSkills: data.loadedSkills || [],
      });
    }
    return items.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  } catch (err) {
    if (err.code === "ENOENT") return [];
    throw err;
  }
}
