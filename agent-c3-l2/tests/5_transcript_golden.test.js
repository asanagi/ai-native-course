// tests/5_transcript_golden.test.js  (Layer 1 — lesson 3.2 claims vs. shipped reality)
// Reproduces the on-screen output of agent_class3/lesson3_2/lesson_page.md from the
// checked-in code and docs, so the footage never shows numbers the sample cannot make.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";
import { makeWorkspace, removeWorkspace, PKG_ROOT } from "./helpers/workspace.js";
import { startStubProvider } from "./helpers/stub_provider.js";

const prevCwd = process.cwd();
// The lesson's provider answers with 3,072-float vectors, so the stub does too.
const stub = await startStubProvider({ dims: 3072 });
process.env.LLM_BASE_URL = stub.baseUrl;
process.env.LLM_API_KEY = "sk-test-123";
process.env.LLM_MODEL = "gemini-3.5-flash-lite";
delete process.env.EMBEDDING_MODEL;

// tools.js resolves docs/ from process.cwd() at module load.
const real = await makeWorkspace({ realDocs: true });
process.chdir(real.root);
const { buildRagIndex, collectIndexFiles } = await import("../src/rag.js");
const { executeTool } = await import("../src/tools.js");

test.after(async () => {
  process.chdir(prevCwd);
  await stub.close();
  await removeWorkspace(real.root);
});

test("the indexed corpus is exactly the six documents in the lesson's file layout", async () => {
  assert.deepEqual(await collectIndexFiles(real.root), [
    "docs/billing-policy.md",
    "docs/onboarding-guide.md",
    "docs/plans.md",
    "docs/security-compliance.md",
    "docs/sla-terms.md",
    "docs/support-escalation.md",
  ]);
});

test("the index build reproduces the transcript: 6 files, 16 chunks, 3072 dims", async () => {
  const index = await buildRagIndex(real.root);
  assert.equal(index.fileCount, 6);
  assert.equal(index.chunkCount, 16);
  assert.equal(index.dimensions, 3072);
  assert.equal(index.model, "gemini-embedding-001");
});

test("billing-policy.md chunks at the line ranges drawn in the ASCII pipeline", async () => {
  const index = await buildRagIndex(real.root);
  const spans = index.chunks
    .filter((c) => c.source === "docs/billing-policy.md")
    .map((c) => `${c.startLine}-${c.endLine}`);
  // Lesson diagram: [Chunk 1: L1-10] --(80-char overlap)--> [Chunk 2: L7-16]
  assert.deepEqual(spans, ["1-10", "7-16", "16-21", "18-24"]);
});

test("the per-chunk line spans stay inside their file", async () => {
  const index = await buildRagIndex(real.root);
  for (const c of index.chunks) {
    const lines = (await fs.readFile(path.join(real.root, c.source), "utf8")).split(/\r?\n/);
    assert.ok(c.endLine <= lines.length, `${c.id} claims line ${c.endLine} of ${lines.length}`);
  }
});

test("the lesson's motivating question really is invisible to exact keyword search", async () => {
  for (const phrase of ["money back", "cancel early"]) {
    const hits = await executeTool("search_files", { query: phrase });
    assert.match(
      hits,
      /^\(no matches for "/,
      `"${phrase}" was expected to miss, but search_files found it`
    );
  }
});

test("...while the clause the answer lives in does carry the quoted markers", async () => {
  const text = await fs.readFile(path.join(PKG_ROOT, "docs", "billing-policy.md"), "utf8");
  assert.match(text, /CLAUSE-REF-30/);
  assert.match(text, /prorated reimbursement/);
  assert.doesNotMatch(text, /money back/i);
  assert.doesNotMatch(text, /cancel early/i);
});

test("chunk 2 starts on policy line 7, but carries only that line's tail", async () => {
  const text = await fs.readFile(path.join(PKG_ROOT, "docs", "billing-policy.md"), "utf8");
  const { chunkText } = await import("../src/rag.js");
  const [first, second] = chunkText(text);
  assert.equal(first.endLine, 10);
  assert.equal(second.startLine, 7);
  // Measured: the 80-character window opens inside line 7, so the overlap keeps
  // the wording that answers the question without repeating the whole bullet.
  assert.equal(second.text.split("\n")[0], "Manager countersignature before refund settlement.");
  assert.ok(text.split(/\r?\n/)[6].includes(second.text.split("\n")[0]));
});

test(".env.example advertises both embedding models the lesson names", async () => {
  const env = await fs.readFile(path.join(PKG_ROOT, ".env.example"), "utf8");
  assert.match(env, /^EMBEDDING_MODEL=gemini-embedding-001$/m);
  assert.match(env, /^# EMBEDDING_MODEL=nomic-embed-text$/m);
});

test("the three files the lesson calls new or changed are the only rag surface", async () => {
  for (const rel of ["src/rag.js", "src/llm.js", "src/index_docs.js"]) {
    assert.ok(await fs.readFile(path.join(PKG_ROOT, rel), "utf8"), `${rel} missing`);
  }
  const rag = await fs.readFile(path.join(PKG_ROOT, "src", "rag.js"), "utf8");
  assert.match(rag, /const INDEX_EXTS = new Set\(\[".md", ".txt"\]\)/);
  assert.match(rag, /const batchSize = 16/);
  assert.match(rag, /chunkSize = 480, overlap = 80/);
});
