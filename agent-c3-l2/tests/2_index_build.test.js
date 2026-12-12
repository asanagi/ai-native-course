// tests/2_index_build.test.js  (Layer 1/2 — lesson 3.2 delta: src/rag.js discovery
// + index persistence, driven by the deterministic /embeddings stub)
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";
import { makeWorkspace, longDoc, removeWorkspace } from "./helpers/workspace.js";
import { startStubProvider, hashVector } from "./helpers/stub_provider.js";

const prevCwd = process.cwd();
const stub = await startStubProvider({ dims: 6 });

// llm.js snapshots the provider env at module load, so it must be armed first.
process.env.LLM_BASE_URL = stub.baseUrl;
process.env.LLM_API_KEY = "test-key";
process.env.LLM_MODEL = "stub-chat";
process.env.EMBEDDING_MODEL = "stub-embed-1";
const { collectIndexFiles, readRagIndex, buildRagIndex } = await import("../src/rag.js");

const made = [];
async function workspace(opts) {
  const ws = await makeWorkspace(opts);
  made.push(ws.root);
  return ws;
}
test.after(async () => {
  process.chdir(prevCwd);
  await stub.close();
  for (const root of made) await removeWorkspace(root);
});

test("collectIndexFiles lists docs/ paths relative to the root, sorted", async () => {
  const ws = await workspace({
    files: {
      "zeta.md": "z\n",
      "alpha.txt": "a\n",
      "mid.md": "m\n",
    },
  });
  assert.deepEqual(await collectIndexFiles(ws.root), [
    "docs/alpha.txt",
    "docs/mid.md",
    "docs/zeta.md",
  ]);
});

test("paths use forward slashes even on Windows", async () => {
  const ws = await workspace({ files: { "nested/deeper/page.md": "n\n" } });
  const files = await collectIndexFiles(ws.root);
  assert.deepEqual(files, ["docs/nested/deeper/page.md"]);
  assert.ok(!files[0].includes("\\"));
});

test("hidden dotfiles and dot-directories are skipped", async () => {
  const ws = await workspace({
    files: { ".secret.md": "s\n", ".cache/inner.md": "i\n", "visible.md": "v\n" },
  });
  assert.deepEqual(await collectIndexFiles(ws.root), ["docs/visible.md"]);
});

test("PIN: INDEX_EXTS is .md/.txt only — .json is searchable but never embedded", async () => {
  const ws = await workspace({
    files: { "a.md": "1\n", "b.txt": "2\n", "c.json": { x: 1 }, "d.csv": "4\n", "e.html": "5" },
  });
  assert.deepEqual(await collectIndexFiles(ws.root), ["docs/a.md", "docs/b.txt"]);
});

test("PIN: nothing outside docs/ is indexed, so tests/ and .agent/ stay invisible", async () => {
  const ws = await workspace({ files: { "note.md": "note\n" } });
  await fs.writeFile(path.join(ws.root, "scratch.md"), "root level\n", "utf8");
  await fs.mkdir(path.join(ws.root, "tests"), { recursive: true });
  await fs.writeFile(path.join(ws.root, "tests", "helper.md"), "test doc\n", "utf8");
  await fs.mkdir(path.join(ws.root, ".agent"), { recursive: true });
  await fs.writeFile(path.join(ws.root, ".agent", "stale.md"), "stale\n", "utf8");
  assert.deepEqual(await collectIndexFiles(ws.root), ["docs/note.md"]);
});

test("collectIndexFiles rejects when the workspace has no docs/ folder", async () => {
  const ws = await workspace();
  await fs.rm(path.join(ws.root, "docs"), { recursive: true, force: true });
  await assert.rejects(() => collectIndexFiles(ws.root), (err) => {
    assert.equal(err.code, "ENOENT");
    return true;
  });
});

test("readRagIndex returns null when no index exists yet", async () => {
  const ws = await workspace({ files: { "a.md": "a\n" } });
  assert.equal(await readRagIndex(ws.root), null);
});

test("readRagIndex surfaces a corrupt index instead of silently rebuilding", async () => {
  const ws = await workspace({ files: { "a.md": "a\n" } });
  await fs.mkdir(path.join(ws.root, ".agent"), { recursive: true });
  await fs.writeFile(ws.indexPath(), "{ not json", "utf8");
  await assert.rejects(() => readRagIndex(ws.root), (err) => {
    assert.notEqual(err.code, "ENOENT");
    return true;
  });
});

test("buildRagIndex writes the documented payload shape and nothing else", async () => {
  const ws = await workspace({ files: { "a.md": "# A\nfirst line\nsecond line\n" } });
  const index = await buildRagIndex(ws.root);
  assert.deepEqual(Object.keys(index).sort(), [
    "chunkCount",
    "chunks",
    "createdAt",
    "dimensions",
    "fileCount",
    "model",
  ]);
  assert.equal(index.model, "stub-embed-1");
  assert.equal(index.fileCount, 1);
  assert.equal(index.chunkCount, index.chunks.length);
  assert.equal(index.dimensions, 6);
  assert.equal(new Date(index.createdAt).toISOString(), index.createdAt);
  const onDisk = await readRagIndex(ws.root);
  assert.deepEqual(onDisk, index);
});

test("the persisted index is readable pretty-printed JSON with a trailing newline", async () => {
  const ws = await workspace({ files: { "a.md": "# A\nbody\n" } });
  await buildRagIndex(ws.root);
  const raw = await fs.readFile(ws.indexPath(), "utf8");
  assert.ok(raw.endsWith("\n"));
  assert.ok(raw.includes('\n  "chunks": ['), "index is indented, not minified");
});

test("chunk ids are <rel>#<1-based position> and carry their line span", async () => {
  const ws = await workspace({ files: { "p.md": longDoc("ZED", 2), "q.md": "one\ntwo\n" } });
  const index = await buildRagIndex(ws.root);
  const ids = index.chunks.map((c) => c.id);
  assert.equal(ids[0], "docs/p.md#1");
  assert.ok(ids.some((id) => id === "docs/q.md#1"));
  // Per-file counters restart at 1 and increase by exactly one.
  const seen = new Map();
  for (const c of index.chunks) {
    const next = (seen.get(c.source) || 0) + 1;
    assert.equal(c.id, `${c.source}#${next}`);
    seen.set(c.source, next);
  }
  for (const c of index.chunks) {
    assert.equal(typeof c.startLine, "number");
    assert.equal(typeof c.endLine, "number");
    assert.ok(c.endLine >= c.startLine);
    assert.ok(Array.isArray(c.embedding) && c.embedding.length === 6);
  }
});

test("embeddings are requested in batches of 16 and stay aligned with their chunk", async () => {
  const ws = await workspace({ files: { "big.md": longDoc("BULK", 24) } });
  const before = stub.embeds.length;
  const index = await buildRagIndex(ws.root);
  const calls = stub.embeds.slice(before);
  assert.ok(index.chunkCount > 16, `fixture should exceed one batch, got ${index.chunkCount}`);
  assert.equal(calls.length, Math.ceil(index.chunkCount / 16));
  const sent = calls.flatMap((call) => {
    assert.ok(call.body.input.length <= 16, "a batch never exceeds the documented 16");
    assert.equal(call.body.model, "stub-embed-1");
    return call.body.input;
  });
  // Every chunk is embedded exactly once, in chunk order.
  assert.deepEqual(sent, index.chunks.map((c) => c.text));
});

test("vectors stay attached to the right chunk even when the provider answers out of order", async () => {
  const ws = await workspace({ files: { "o.md": longDoc("ODR", 3) } });
  const ordered = await buildRagIndex(ws.root);
  stub.scrambleNextEmbedding();
  const shuffled = await buildRagIndex(ws.root);
  assert.ok(shuffled.chunkCount >= 2, "fixture needs two chunks for a reversal to matter");
  assert.deepEqual(shuffled.chunks.map((c) => c.id), ordered.chunks.map((c) => c.id));
  shuffled.chunks.forEach((c, i) => {
    // embedTexts() sorts the response by `index`, so each chunk must still hold
    // the vector for its own text rather than its neighbour's.
    assert.deepEqual(c.embedding, hashVector(c.text, 6), `chunk ${c.id} holds a foreign vector`);
    assert.deepEqual(c.embedding, ordered.chunks[i].embedding);
  });
});

test("re-indexing unchanged text reproduces identical vectors", async () => {
  const ws = await workspace({ files: { "d.md": "# D\nstable content\n" } });
  const a = await buildRagIndex(ws.root);
  const b = await buildRagIndex(ws.root);
  assert.deepEqual(a.chunks.map((c) => c.embedding), b.chunks.map((c) => c.embedding));
});

test("buildRagIndex overwrites an existing index after the corpus changes", async () => {
  const ws = await workspace({ files: { "a.md": "# A\none\n" } });
  const first = await buildRagIndex(ws.root);
  await ws.writeDoc("b.md", "# B\ntwo\nthree\n");
  const second = await buildRagIndex(ws.root);
  assert.equal(first.fileCount, 1);
  assert.equal(second.fileCount, 2);
  assert.ok(second.chunks.some((c) => c.source === "docs/b.md"));
  const raw = await fs.readFile(ws.indexPath(), "utf8");
  assert.ok(!raw.includes("docs/a.md#2") || first.chunkCount > 1);
});

test("an empty docs/ tree produces an empty but valid index", async () => {
  const ws = await workspace();
  const before = stub.embeds.length;
  const index = await buildRagIndex(ws.root);
  assert.equal(index.fileCount, 0);
  assert.equal(index.chunkCount, 0);
  assert.equal(index.dimensions, 0);
  assert.deepEqual(index.chunks, []);
  assert.equal(stub.embeds.length, before, "no chunks means no /embeddings call");
});

test("an embedding outage aborts the build with the provider's status and body", async () => {
  const ws = await workspace({ files: { "a.md": "# A\nbody line\n" } });
  const disarm = stub.failNextEmbed(503, "embed quota exceeded");
  await assert.rejects(() => buildRagIndex(ws.root), (err) => {
    assert.equal(err.message, "Embed HTTP 503: embed quota exceeded");
    return true;
  });
  disarm();
  assert.equal(await readRagIndex(ws.root), null, "a failed build leaves no index behind");
});

test("buildRagIndex defaults its root to the current working directory", async () => {
  const ws = await workspace({ files: { "cwd-only.md": "# CWD\nline\n" } });
  process.chdir(ws.root);
  const index = await buildRagIndex();
  assert.deepEqual(index.chunks.map((c) => c.source), ["docs/cwd-only.md"]);
  assert.ok(await fs.stat(path.join(ws.root, ".agent", "rag_index.json")));
});
