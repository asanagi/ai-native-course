// tests/helpers/workspace.js
// Throwaway workspace under node_modules/.cache (gitignored). src/memory.js resolves
// MEMORY_DIR from process.cwd() at module load and src/tools.js snapshots cwd the same
// way, so unit tests must chdir into this directory BEFORE importing src/*.js, and the
// CLI must be spawned with cwd set to it.
//
// The shipped tree is copied verbatim (src/, public/, package.json, README.md) so a
// golden can prove lesson_page.md's on-screen output rather than a synthetic stand-in.
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const PKG_ROOT = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "..",
  ".."
);
const SCRATCH = path.join(PKG_ROOT, "node_modules", ".cache", "ac2-l2-tests");

export async function makeWorkspace(files = {}) {
  await fs.mkdir(SCRATCH, { recursive: true });
  const root = await fs.mkdtemp(path.join(SCRATCH, "ws-"));
  for (const rel of ["src", "public"]) {
    await fs.cp(path.join(PKG_ROOT, rel), path.join(root, rel), { recursive: true });
  }
  for (const rel of ["package.json", "README.md"]) {
    await fs.copyFile(path.join(PKG_ROOT, rel), path.join(root, rel));
  }
  for (const [rel, text] of Object.entries(files)) await write(root, rel, text);
  return {
    root,
    file: (...parts) => path.join(root, ...parts),
    write: (rel, text) => write(root, rel, text),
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

export async function readMemoryText(ws) {
  return fs.readFile(memoryFile(ws), "utf8");
}

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
