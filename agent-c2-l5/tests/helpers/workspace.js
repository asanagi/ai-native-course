// tests/helpers/workspace.js
// Throwaway workspace under node_modules/.cache (gitignored). src/sessions.js resolves
// SESSIONS_DIR from process.cwd() at module load and src/tools.js snapshots it too, so
// unit tests chdir here BEFORE importing src/*.js, while the studio is spawned with cwd
// set to the workspace.
//
// The shipped tree is copied verbatim (src/, public/, skills/, package.json, README.md,
// AGENTS.md) so a golden proves lesson_page.md's on-screen behaviour rather than a
// synthetic stand-in.
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const PKG_ROOT = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "..",
  ".."
);
const SCRATCH = path.join(PKG_ROOT, "node_modules", ".cache", "ac2-l5-tests");
export const SESSIONS_REL = path.join(".agent", "sessions");

// skills === undefined copies the shipped playbooks; null skips the folder; an object
// writes `skills/<key>/SKILL.md` for each entry.
export async function makeWorkspace({ agentsMd, skills, files = {} } = {}) {
  await fs.mkdir(SCRATCH, { recursive: true });
  const root = await fs.mkdtemp(path.join(SCRATCH, "ws-"));
  for (const rel of ["src", "public", "skills"]) {
    await fs.cp(path.join(PKG_ROOT, rel), path.join(root, rel), { recursive: true });
  }
  for (const rel of ["package.json", "README.md", "AGENTS.md"]) {
    await fs.copyFile(path.join(PKG_ROOT, rel), path.join(root, rel));
  }
  if (agentsMd) await fs.writeFile(path.join(root, "AGENTS.md"), agentsMd, "utf8");
  if (skills === null) {
    await fs.rm(path.join(root, "skills"), { recursive: true, force: true });
  } else if (skills) {
    await fs.rm(path.join(root, "skills"), { recursive: true, force: true });
    for (const [name, text] of Object.entries(skills)) {
      await write(root, path.join("skills", name, "SKILL.md"), text);
    }
  }
  for (const [rel, text] of Object.entries(files)) await write(root, rel, text);
  return {
    root,
    file: (...parts) => path.join(root, ...parts),
    write: (rel, text) => write(root, rel, text),
    writeSkill: (name, text) => write(root, path.join("skills", name, "SKILL.md"), text),
    sessionFile: (id) => path.join(root, SESSIONS_REL, `${id}.json`),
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

// A session file shaped exactly like what src/sessions.js writes.
export async function writeSessionFile(ws, { id, title, updatedAt = "2026-01-01T00:00:00.000Z", messages = [], loadedSkills = [] }) {
  return ws.write(path.join(SESSIONS_REL, `${id}.json`), { id, title, updatedAt, messages, loadedSkills });
}

export const readJson = async (file) => JSON.parse(await fs.readFile(file, "utf8"));

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
