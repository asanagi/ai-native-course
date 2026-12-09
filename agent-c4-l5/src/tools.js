// src/tools.js
import fs from "node:fs/promises";
import path from "node:path";
import { saveMemory, recallMemories } from "./memory.js";
import { loadSkill } from "./skills.js";
import { searchKnowledge } from "./rag.js";
import { fetchWebPage } from "./web_fetch.js";

const WORKSPACE = process.cwd();
const DOCS_DIR = "docs";
const DOCS_ROOT = path.resolve(WORKSPACE, DOCS_DIR);
const MAX_OUTPUT_CHARS = 8000;
const DOC_EXTS = new Set([".md", ".txt", ".json"]);

// Multimodal vision: image extensions we can encode, and a hard size cap so a
// huge screenshot can never blow up the request payload.
const IMAGE_MIMES = {
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
};
const MAX_IMAGE_BYTES = 4 * 1024 * 1024; // 4 MB
// Marker prefix that flags a tool result as carrying an inline image so the
// agent loop can bridge it into a companion vision message (see agent.js).
export const IMAGE_MARKER = "[IMAGE_ATTACHMENT]";

function resolveSafePath(relPath = ".") {
  const target = path.resolve(WORKSPACE, relPath);
  const rel = path.relative(WORKSPACE, target);
  if (rel.startsWith("..") || path.isAbsolute(rel)) {
    throw new Error(`Access denied: "${relPath}" escapes workspace.`);
  }
  return target;
}

function resolveSafeDocPath(relPath = ".") {
  const target = path.resolve(DOCS_ROOT, relPath);
  const rel = path.relative(DOCS_ROOT, target);
  if (rel.startsWith("..") || path.isAbsolute(rel)) {
    throw new Error(`Access denied: "${relPath}" escapes docs directory.`);
  }
  return target;
}

async function searchFilesRecursive(dir, needle, matches, maxResults) {
  if (matches.length >= maxResults) return;
  const entries = await fs.readdir(dir, { withFileTypes: true });
  for (const entry of entries) {
    if (matches.length >= maxResults) break;
    if (entry.name.startsWith(".")) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      await searchFilesRecursive(full, needle, matches, maxResults);
      continue;
    }
    const ext = path.extname(entry.name).toLowerCase();
    if (!DOC_EXTS.has(ext)) continue;
    const raw = await fs.readFile(full, "utf8");
    const rel = path.relative(WORKSPACE, full).replace(/\\/g, "/");
    const lines = raw.split(/\r?\n/);
    for (let i = 0; i < lines.length; i++) {
      if (lines[i].toLowerCase().includes(needle)) {
        matches.push(`${rel}:${i + 1}: ${lines[i].trim().slice(0, 140)}`);
        if (matches.length >= maxResults) break;
      }
    }
  }
}

export const TOOL_POLICIES = {
  list_dir: { readOnly: true, requiresApproval: false },
  read_file: { readOnly: true, requiresApproval: false },
  search_files: { readOnly: true, requiresApproval: false },
  search_knowledge: { readOnly: true, requiresApproval: false },
  fetch_url: { readOnly: true, requiresApproval: false },
  get_local_time: { readOnly: true, requiresApproval: false },
  save_memory: { readOnly: false, requiresApproval: false },
  recall_memories: { readOnly: true, requiresApproval: false },
  load_skill: { readOnly: true, requiresApproval: false },
  inspect_image: { readOnly: true, requiresApproval: false },
  write_file: { readOnly: false, requiresApproval: true },
  patch_file: { readOnly: false, requiresApproval: true },
};

export function getToolPolicy(name) {
  return TOOL_POLICIES[name] || { readOnly: false, requiresApproval: true };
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
      name: "search_files",
      description:
        "Live case-insensitive keyword search across business documents in docs/. Best for exact clause IDs, product SKUs, form codes, or quoted phrases.",
      parameters: {
        type: "object",
        properties: {
          query: { type: "string", description: "Exact keyword, clause ID, SKU, or quoted phrase" },
          path: { type: "string", description: "Optional subfolder inside docs/ (default '.')" },
          maxResults: { type: "number", description: "Max matching lines (default 20)" },
        },
        required: ["query"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "search_knowledge",
      description:
        "Hybrid semantic + keyword RAG search over indexed documents in .agent/rag_index.json. Best for conceptual policy, plan, or SLA questions.",
      parameters: {
        type: "object",
        properties: {
          query: { type: "string", description: "Natural language question or topic" },
          topK: { type: "number", description: "Number of chunks to return (default 4)" },
        },
        required: ["query"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "fetch_url",
      description:
        "Fetch a public http/https documentation page with timeout guards and clean HTML text extraction.",
      parameters: {
        type: "object",
        properties: {
          url: { type: "string", description: "Public https:// or http:// URL to read" },
        },
        required: ["url"],
      },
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
          key: { type: "string", description: "Short snake_case key, e.g. db_engine" },
          value: { type: "string", description: "Concrete project fact to remember" },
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
          query: { type: "string", description: "Optional keyword filter" },
        },
        required: [],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "load_skill",
      description: "Load the full step-by-step instructions of a skill by name.",
      parameters: {
        type: "object",
        properties: {
          name: { type: "string", description: "Skill name from catalog" },
        },
        required: ["name"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "inspect_image",
      description:
        "Load a local workspace image (PNG/JPEG/WebP) as a Base64 data URL so the model can visually inspect a screenshot, mockup, or architecture diagram.",
      parameters: {
        type: "object",
        properties: {
          path: {
            type: "string",
            description: "Workspace-relative image path, e.g. assets/architecture-diagram.png",
          },
        },
        required: ["path"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "write_file",
      description: "Create a new UTF-8 file or overwrite a small config file inside the workspace.",
      parameters: {
        type: "object",
        properties: {
          path: { type: "string", description: "Workspace-relative file path" },
          content: { type: "string", description: "Full UTF-8 text content to write" },
        },
        required: ["path", "content"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "patch_file",
      description: "Apply a targeted search-and-replace edit to an existing workspace file. Fails unless oldText matches exactly once.",
      parameters: {
        type: "object",
        properties: {
          path: { type: "string", description: "Workspace-relative file path" },
          oldText: { type: "string", description: "Exact existing text to replace (must appear once)" },
          newText: { type: "string", description: "Replacement text" },
        },
        required: ["path", "oldText", "newText"],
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
  async search_files({ query, path: rel = ".", maxResults = 20 }) {
    const needle = String(query || "").trim().toLowerCase();
    if (!needle) throw new Error("search_files requires a non-empty query.");
    const root = resolveSafeDocPath(rel);
    const cap = Math.min(Math.max(1, Number(maxResults) || 20), 50);
    const matches = [];
    await searchFilesRecursive(root, needle, matches, cap);
    return matches.length ? matches.join("\n") : `(no matches for "${query}")`;
  },
  async search_knowledge({ query, topK = 4 }) {
    const hits = await searchKnowledge(query, { topK: Math.min(Number(topK) || 4, 8) });
    return JSON.stringify(hits, null, 2);
  },
  async fetch_url({ url }) {
    const page = await fetchWebPage(url);
    return `[Source: ${page.url}]\n${page.text}`;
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
  async inspect_image({ path: rel = "" }) {
    if (!rel.trim()) throw new Error("inspect_image requires a non-empty path.");
    const target = resolveSafePath(rel);
    const mime = IMAGE_MIMES[path.extname(target).toLowerCase()];
    if (!mime) {
      throw new Error(`inspect_image only supports ${Object.keys(IMAGE_MIMES).join(", ")} files.`);
    }
    const stat = await fs.stat(target);
    if (stat.size > MAX_IMAGE_BYTES) {
      throw new Error(
        `Image too large: ${(stat.size / 1e6).toFixed(1)}MB exceeds the ${(MAX_IMAGE_BYTES / 1e6).toFixed(0)}MB cap.`
      );
    }
    const buf = await fs.readFile(target);
    const dataUrl = `data:${mime};base64,${buf.toString("base64")}`;
    // First line is a short, provider-safe confirmation; the raw Base64 rides
    // on the second line and is lifted into a vision message by the agent loop.
    return `${IMAGE_MARKER} ${rel}\n${dataUrl}`;
  },
  async write_file({ path: rel = "", content = "" }) {
    if (!rel.trim()) throw new Error("write_file requires a non-empty path.");
    const target = resolveSafePath(rel);
    await fs.mkdir(path.dirname(target), { recursive: true });
    await fs.writeFile(target, String(content), "utf8");
    return `Wrote ${Buffer.byteLength(String(content), "utf8")} bytes to ${rel}`;
  },
  async patch_file({ path: rel = "", oldText = "", newText = "" }) {
    if (!rel.trim()) throw new Error("patch_file requires a non-empty path.");
    if (!oldText) throw new Error("patch_file requires non-empty oldText.");
    const target = resolveSafePath(rel);
    const current = await fs.readFile(target, "utf8");
    const occurrences = current.split(oldText).length - 1;
    if (occurrences === 0) throw new Error(`oldText not found in ${rel}.`);
    if (occurrences > 1) {
      throw new Error(`oldText matched ${occurrences} times in ${rel}; provide more context.`);
    }
    const updated = current.replace(oldText, newText);
    await fs.writeFile(target, updated, "utf8");
    return `Patched ${rel} successfully.`;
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
