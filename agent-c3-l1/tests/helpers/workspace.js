// tests/helpers/workspace.js
// Throwaway workspace under node_modules/.cache (gitignored). tools.js, context.js,
// memory.js, sessions.js and server.js all snapshot process.cwd() at module load,
// so callers must chdir (or spawn) into this directory BEFORE importing src/*.js.
//
// The real docs/ corpus is copied verbatim from the sample, so the transcript
// golden in 4_transcript_golden.test.js proves lesson_page.md's on-screen output
// rather than a synthetic stand-in.
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const PKG_ROOT = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "..",
  ".."
);
const SCRATCH = path.join(PKG_ROOT, "node_modules", ".cache", "ac3-l1-tests");

// Edge cases the shipped docs/ deliberately does not contain.
const EDGE_DOCS = {
  "nested/deep-notes.md": "# Deep Notes\nThe marker DEEP-NEST-77 lives in a subfolder.\n",
  ".hidden-note.md": "HIDDEN-DOT-01 must never surface from search_files.\n",
  "notes.csv": "id,text\n1,CSVONLY-31 should be skipped by DOC_EXTS\n",
  "notes.json": { jsonl: "JSONDOC-41 is searchable because .json is a doc extension" },
  "long-line.md": `LONG-99 ${"x".repeat(220)}\n`,
  "many-lines.md": Array.from({ length: 60 }, (_, i) => `BULK-7 ${i + 1}`).join("\n") + "\n",
};

export async function makeWorkspace() {
  await fs.mkdir(SCRATCH, { recursive: true });
  const root = await fs.mkdtemp(path.join(SCRATCH, "ws-"));
  await fs.cp(path.join(PKG_ROOT, "docs"), path.join(root, "docs"), { recursive: true });
  // The shipped skill catalog, so load_skill / /api/state see the real names.
  await fs.cp(path.join(PKG_ROOT, "skills"), path.join(root, "skills"), { recursive: true });
  await fs.writeFile(
    path.join(root, "AGENTS.md"),
    "# Test Workspace\nPrefer concise answers.\nROOTONLY-55 sits outside docs/.\n",
    "utf8"
  );
  for (const [rel, body] of Object.entries(EDGE_DOCS)) {
    const target = path.join(root, "docs", rel);
    await fs.mkdir(path.dirname(target), { recursive: true });
    const text = typeof body === "string" ? body : JSON.stringify(body, null, 2) + "\n";
    await fs.writeFile(target, text, "utf8");
  }
  return {
    root,
    doc: (...parts) => path.join(root, "docs", ...parts),
    writeDoc: async (rel, text) => {
      const target = path.join(root, "docs", rel);
      await fs.mkdir(path.dirname(target), { recursive: true });
      await fs.writeFile(target, text, "utf8");
      return target;
    },
  };
}

export async function removeWorkspace(root) {
  await fs.rm(root, { recursive: true, force: true });
}

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
