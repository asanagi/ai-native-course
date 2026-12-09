// src/context.js
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { readMemories } from "./memory.js";
import { formatSkillCatalog, listSkills } from "./skills.js";

const MAX_RULES_CHARS = 4000;

export async function loadWorkspaceRules(rootDir = process.cwd()) {
  const rulesPath = path.join(rootDir, "AGENTS.md");
  try {
    const raw = await fs.readFile(rulesPath, "utf8");
    const trimmed = raw.trim();
    if (!trimmed) return { found: false, content: "" };
    if (trimmed.length <= MAX_RULES_CHARS) {
      return { found: true, content: trimmed };
    }
    const clipped = trimmed.slice(0, MAX_RULES_CHARS).trimEnd();
    return {
      found: true,
      content: `${clipped}\n\n[Truncated at ${MAX_RULES_CHARS} chars]`,
    };
  } catch (err) {
    if (err.code === "ENOENT") return { found: false, content: "" };
    throw err;
  }
}

export function getRuntimeContext(rootDir = process.cwd()) {
  const today = new Date().toISOString().slice(0, 10);
  return [
    `- Working Dir: ${rootDir}`,
    `- Platform: ${os.platform()} (${os.arch()})`,
    `- Node.js: ${process.version}`,
    `- Date: ${today}`,
  ].join("\n");
}

export function formatSavedMemories(memories) {
  if (!memories.length) return "(No saved memories yet)";
  return memories
    .map((m) => `- [${m.category}] ${m.key}: ${m.value}`)
    .join("\n");
}

export async function buildSystemPrompt(rootDir = process.cwd()) {
  const rules = await loadWorkspaceRules(rootDir);
  const memories = await readMemories();
  const skills = await listSkills(rootDir);
  const runtime = getRuntimeContext(rootDir);
  const rulesBody = rules.found
    ? rules.content
    : "(No AGENTS.md found in workspace root)";

  const content = [
    "You are a local Node.js engineering assistant.",
    "Workspace rules and saved memories below are already loaded in context.",
    "Answer from them directly without calling recall_memories or read_file",
    "unless you need details missing below. Call save_memory on new facts.",
    "Use search_files only for exact clause IDs, SKUs, form codes, or literal strings inside docs/.",
    "Use search_knowledge (preferred over search_files or read_file) for conceptual docs, policies, or paraphrased how-to questions.",
    "Use fetch_url for public web documentation URLs when needed.",
    "Use patch_file for targeted edits to existing files (provide unique oldText), and write_file only for new files or full rewrites.",
    "Cite every retrieved fact inline as [Source: path_or_url]. Never invent sources.",
    "When a task matches a skill below, call load_skill(name) first.",
    "",
    "## Runtime Environment",
    runtime,
    "",
    "## Workspace Rules (AGENTS.md)",
    rulesBody,
    "",
    "## Saved Project Memories (.agent/memory.json)",
    formatSavedMemories(memories),
    "",
    "## Available Skills (Catalog Only)",
    formatSkillCatalog(skills),
  ].join("\n");

  return { role: "system", content };
}
