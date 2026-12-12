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
const SCRATCH = path.join(PKG_ROOT, "node_modules", ".cache", "ac3-l2-tests");

export async function makeWorkspace({ realDocs = false, files = {} } = {}) {
  await fs.mkdir(SCRATCH, { recursive: true });
  const root = await fs.mkdtemp(path.join(SCRATCH, "ws-"));
  await fs.mkdir(path.join(root, "docs"), { recursive: true });
  if (realDocs) {
    await fs.cp(path.join(PKG_ROOT, "docs"), path.join(root, "docs"), { recursive: true });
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

// Each section is one heading plus 12 ~30-character lines (~400 chars), so
// `longDoc("X", 24)` yields roughly 24 chunks and reliably crosses the 16-chunk
// embedding batch boundary.
export function longDoc(marker, sections = 6) {
  return Array.from({ length: sections }, (_, s) =>
    [`## ${marker} section ${s + 1}`].concat(
      Array.from({ length: 12 }, (_, i) => `${marker} detail ${i + 1} explains refund ${i + 1}`)
    ).join("\n")
  ).join("\n\n") + "\n";
}

export async function removeWorkspace(root) {
  await fs.rm(root, { recursive: true, force: true });
}

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
