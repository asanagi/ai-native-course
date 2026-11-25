// src/tools.js
import fs from "node:fs/promises";
import path from "node:path";
import { saveMemory, recallMemories } from "./memory.js";
import { loadSkill } from "./skills.js";

const WORKSPACE = process.cwd();
const MAX_OUTPUT_CHARS = 8000;

function resolveSafePath(relPath = ".") {
  const target = path.resolve(WORKSPACE, relPath);
  const rel = path.relative(WORKSPACE, target);
  if (rel.startsWith("..") || path.isAbsolute(rel)) {
    throw new Error(`Access denied: "${relPath}" escapes workspace.`);
  }
  return target;
}

export const TOOL_DEFINITIONS = [
  {
    type: "function",
    function: {
      name: "list_dir",
      description: "List files and folders inside a workspace directory.",
      parameters: { type: "object", properties: { path: { type: "string" } }, required: [] },
    },
  },
  {
    type: "function",
    function: {
      name: "read_file",
      description: "Read a UTF-8 text file inside the workspace.",
      parameters: { type: "object", properties: { path: { type: "string" } }, required: ["path"] },
    },
  },
  {
    type: "function",
    function: {
      name: "get_local_time",
      description: "Return the user's current local ISO timestamp.",
      parameters: { type: "object", properties: {}, required: [] },
    },
  },
  {
    type: "function",
    function: {
      name: "save_memory",
      description:
        "Save a durable project fact, architecture decision, or constraint to .agent/memory.json so it survives restarts.",
      parameters: {
        type: "object",
        properties: {
          key: { type: "string", description: "Short snake_case key, e.g. db_engine or test_runner" },
          value: { type: "string", description: "Concrete project fact or decision to remember" },
          category: { type: "string", description: "One of: project, architecture, rule, fact" },
        },
        required: ["key", "value"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "recall_memories",
      description:
        "Search saved persistent memories in .agent/memory.json by keyword, or omit query to inspect all stored memories.",
      parameters: {
        type: "object",
        properties: {
          query: { type: "string", description: "Optional keyword filter; omit to list all saved facts" },
        },
        required: [],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "load_skill",
      description:
        "Load the full step-by-step instructions of a skill by name.",
      parameters: {
        type: "object",
        properties: {
          name: { type: "string", description: "Skill name from catalog" },
        },
        required: ["name"],
      },
    },
  },
];

const handlers = {
  async list_dir({ path: rel = "." }) {
    const entries = await fs.readdir(resolveSafePath(rel), { withFileTypes: true });
    return entries.map((e) => (e.isDirectory() ? `${e.name}/` : e.name)).join("\n") || "(empty)";
  },
  async read_file({ path: rel }) {
    const content = await fs.readFile(resolveSafePath(rel), "utf8");
    return content.length > MAX_OUTPUT_CHARS
      ? content.slice(0, MAX_OUTPUT_CHARS) + "\n...(truncated)"
      : content;
  },
  get_local_time() {
    return new Date().toISOString();
  },
  async save_memory(args) {
    return JSON.stringify(await saveMemory(args));
  },
  async recall_memories({ query = "" } = {}) {
    const matches = await recallMemories(query);
    return matches.length ? JSON.stringify(matches, null, 2) : "(no matching memories saved yet)";
  },
  async load_skill({ name }) {
    return JSON.stringify(await loadSkill(name), null, 2);
  },
};

export async function executeTool(name, rawArgs) {
  try {
    const fn = handlers[name];
    if (!fn) return `Tool Error: Unknown tool "${name}"`;
    const args = typeof rawArgs === "string" ? JSON.parse(rawArgs || "{}") : (rawArgs ?? {});
    return String(await fn(args));
  } catch (err) {
    return `Tool Error (${name}): ${err.message}`;
  }
}
