// src/tools.js
import fs from "node:fs/promises";
import path from "node:path";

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
