// tests/helpers/workspace.js
// A throwaway copy of the sample under node_modules/.cache (gitignored). It exists so a
// spawned script never runs with the repository as its working directory - src/tools.js and
// src/server.js both resolve paths against process.cwd() at module load, so the copy doubles
// as the workspace the agent inspects and as the web root the server serves.
//
// src/llm.js reads LLM_BASE_URL / LLM_API_KEY / LLM_MODEL at MODULE LOAD, so a test controls
// those values either by setting process.env before a dynamic import or by spawning with an
// explicit env, which is what helpers/serve.js does.
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const PKG_ROOT = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "..",
  ".."
);
const SCRATCH = path.join(PKG_ROOT, "node_modules", ".cache", "ac1-l5-tests");
const COPY_DIRS = ["src", "public"];
const COPY_FILES = ["package.json", "README.md", ".env.example", ".gitignore"];

export async function makeWorkspace(files = {}) {
  await fs.mkdir(SCRATCH, { recursive: true });
  const root = await fs.mkdtemp(path.join(SCRATCH, "ws-"));
  for (const rel of COPY_DIRS) {
    await fs.cp(path.join(PKG_ROOT, rel), path.join(root, rel), { recursive: true });
  }
  for (const rel of COPY_FILES) {
    await fs.copyFile(path.join(PKG_ROOT, rel), path.join(root, rel));
  }
  for (const [rel, text] of Object.entries(files)) await write(root, rel, text);
  return {
    root,
    file: (...parts) => path.join(root, ...parts),
    write: (rel, text) => write(root, rel, text),
    remove: (rel) => fs.rm(path.join(root, rel), { recursive: true, force: true }),
  };
}

async function write(root, rel, text) {
  const target = path.join(root, rel);
  await fs.mkdir(path.dirname(target), { recursive: true });
  await fs.writeFile(target, typeof text === "string" ? text : JSON.stringify(text, null, 2) + "\n", "utf8");
  return target;
}

export async function removeWorkspace(root) {
  // Windows refuses to delete a directory the test process is still sitting in.
  if (process.cwd().startsWith(root)) process.chdir(PKG_ROOT);
  await fs.rm(root, { recursive: true, force: true });
}

// Reads a shipped file from the sample itself (never the copy) for contract tests.
export const readShipped = (rel) => fs.readFile(path.join(PKG_ROOT, rel), "utf8");
