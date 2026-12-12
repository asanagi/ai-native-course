// tests/helpers/workspace.js
// Throwaway workspace under node_modules/.cache (gitignored). src/tools.js snapshots
// process.cwd() at module load, so the CLI must be spawned INSIDE this directory.
//
// The shipped tree is copied verbatim (src/, public/, package.json, README.md) because
// lesson_page.md's transcript is a real `list_dir(src)` / `read_file(package.json)`
// session: 3_transcript_golden.test.js proves the on-screen output instead of a
// synthetic stand-in.
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const PKG_ROOT = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "..",
  ".."
);
const SCRATCH = path.join(PKG_ROOT, "node_modules", ".cache", "ac2-l1-tests");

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

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
