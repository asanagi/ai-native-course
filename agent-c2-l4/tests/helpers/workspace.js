// tests/helpers/workspace.js
// Throwaway workspace under node_modules/.cache (gitignored). src/tools.js captures
// process.cwd() at module load and src/memory.js resolves .agent/memory.json from it, so
// unit tests chdir here BEFORE importing src/*.js and the CLI is spawned with cwd set to
// it. listSkills/loadSkill take an explicit rootDir, which is what lets one test hold
// several skill layouts at once.
//
// The shipped tree is copied verbatim (src/, public/, skills/, package.json, README.md,
// AGENTS.md) so a golden proves lesson_page.md's on-screen output rather than a synthetic
// stand-in.
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const PKG_ROOT = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "..",
  ".."
);
const SCRATCH = path.join(PKG_ROOT, "node_modules", ".cache", "ac2-l4-tests");

// skills === undefined copies the shipped playbooks; null skips the folder entirely;
// an object writes `skills/<key>/SKILL.md` for each entry.
export async function makeWorkspace({ agentsMd, skills, files = {} } = {}) {
  await fs.mkdir(SCRATCH, { recursive: true });
  const root = await fs.mkdtemp(path.join(SCRATCH, "ws-"));
  for (const rel of ["src", "public"]) {
    await fs.cp(path.join(PKG_ROOT, rel), path.join(root, rel), { recursive: true });
  }
  for (const rel of ["package.json", "README.md"]) {
    await fs.copyFile(path.join(PKG_ROOT, rel), path.join(root, rel));
  }
  if (agentsMd === undefined) {
    await fs.copyFile(path.join(PKG_ROOT, "AGENTS.md"), path.join(root, "AGENTS.md"));
  } else if (agentsMd) {
    await fs.writeFile(path.join(root, "AGENTS.md"), agentsMd, "utf8");
  }
  if (skills === undefined) {
    await fs.cp(path.join(PKG_ROOT, "skills"), path.join(root, "skills"), { recursive: true });
  } else if (skills) {
    for (const [name, text] of Object.entries(skills)) {
      await write(root, path.join("skills", name, "SKILL.md"), text);
    }
  }
  for (const [rel, text] of Object.entries(files)) await write(root, rel, text);
  return {
    root,
    file: (...parts) => path.join(root, ...parts),
    write: (rel, text) => write(root, rel, text),
    writeAgentsMd: (text) => write(root, "AGENTS.md", text),
    writeSkill: (name, text) => write(root, path.join("skills", name, "SKILL.md"), text),
  };
}

async function write(root, rel, text) {
  const target = path.join(root, rel);
  await fs.mkdir(path.dirname(target), { recursive: true });
  await fs.writeFile(target, typeof text === "string" ? text : JSON.stringify(text, null, 2) + "\n", "utf8");
  return target;
}

export async function removeWorkspace(root) {
  await fs.rm(root, { recursive: true, force: true });
}

// .agent/memory.json, exactly where src/memory.js will look for it.
export const memoryFile = (ws) => path.join(ws.root, ".agent", "memory.json");

export async function writeMemories(ws, items) {
  await ws.write(path.join(".agent", "memory.json"), JSON.stringify(items, null, 2) + "\n");
  return memoryFile(ws);
}

export const RULES_MARKER = "[Truncated at 4000 chars]";
export const SKILL_CATALOG_PLACEHOLDER = "(No skills found in skills/*/SKILL.md)";
export const SKILL_TRUNC_MARKER = "[Truncated]";
export const MAX_SKILL_CHARS = 6000;

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
