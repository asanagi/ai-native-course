// tests/helpers/workspace.js
// Throwaway workspace under node_modules/.cache (gitignored). rag.js resolves
// docs/ and .agent/ relative to a rootDir argument (default process.cwd()), and
// llm.js snapshots LLM_BASE_URL/LLM_API_KEY/LLM_MODEL/EMBEDDING_MODEL at module
// load, so callers chdir + set env BEFORE importing src/*.js, or pass an explicit
// rootDir when they only need an isolated corpus.
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const PKG_ROOT = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "..",
  ".."
);
const SCRATCH = path.join(PKG_ROOT, "node_modules", ".cache", "ac3-l4-tests");

export async function makeWorkspace({
  realDocs = false,
  realSkills = false,
  agentsMd = false,
  files = {},
} = {}) {
  await fs.mkdir(SCRATCH, { recursive: true });
  const root = await fs.mkdtemp(path.join(SCRATCH, "ws-"));
  await fs.mkdir(path.join(root, "docs"), { recursive: true });
  if (realDocs) {
    await fs.cp(path.join(PKG_ROOT, "docs"), path.join(root, "docs"), { recursive: true });
  }
  if (realSkills) {
    await fs.cp(path.join(PKG_ROOT, "skills"), path.join(root, "skills"), { recursive: true });
  }
  if (agentsMd) {
    await fs.writeFile(
      path.join(root, "AGENTS.md"),
      "# Test Workspace\nPrefer concise answers.\n",
      "utf8"
    );
  }
  for (const [rel, body] of Object.entries(files)) {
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
    indexPath: () => path.join(root, ".agent", "rag_index.json"),
  };
}

// Hand-built .agent/rag_index.json: searchKnowledge() only reads this file, so a
// literal index gives exact control over ranking without touching an embedding
// model. Entries need { id, source, startLine, endLine, text, embedding }.
export async function writeIndex(
  root,
  { chunks = [], model = "stub-embed-1", dims = null, createdAt = "2026-01-01T00:00:00.000Z" } = {}
) {
  const index = {
    model,
    createdAt,
    fileCount: new Set(chunks.map((c) => c.source)).size,
    chunkCount: chunks.length,
    dimensions: dims ?? chunks[0]?.embedding?.length ?? 0,
    chunks,
  };
  await fs.mkdir(path.join(root, ".agent"), { recursive: true });
  await fs.writeFile(
    path.join(root, ".agent", "rag_index.json"),
    JSON.stringify(index, null, 2) + "\n",
    "utf8"
  );
  return index;
}

export async function removeWorkspace(root) {
  await fs.rm(root, { recursive: true, force: true });
}

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
