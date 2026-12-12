// tests/2_search_knowledge.test.js  (Layer 2 — lesson 3.3 delta: searchKnowledge)
// The index is hand-written and the query vector is scripted, so ranking is fully
// determined by the shipped scoring code rather than by any embedding model.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";
import { makeWorkspace, writeIndex, removeWorkspace } from "./helpers/workspace.js";
import { startStubProvider } from "./helpers/stub_provider.js";

const stub = await startStubProvider({ dims: 3 });
process.env.LLM_BASE_URL = stub.baseUrl;
process.env.LLM_API_KEY = "sk-test-123";
process.env.LLM_MODEL = "stub-chat";
process.env.EMBEDDING_MODEL = "stub-embed-1";
const { searchKnowledge } = await import("../src/rag.js");

const made = [];
async function seeded(chunks) {
  const ws = await makeWorkspace({ files: {} });
  made.push(ws.root);
  await writeIndex(ws.root, { chunks });
  return ws;
}
const chunk = (id, source, startLine, endLine, text, embedding) => ({
  id,
  source,
  startLine,
  endLine,
  text,
  embedding,
});
const REFUND = chunk("docs/a.md#1", "docs/a.md", 1, 5, "annual refund clause", [1, 0, 0]);
const UPTIME = chunk("docs/b.md#1", "docs/b.md", 6, 12, "uptime sla credits", [0, 1, 0]);
const ONBOARD = chunk("docs/c.md#1", "docs/c.md", 1, 4, "seat invitation flow", [0, 0, 1]);
const ANTI = chunk("docs/d.md#1", "docs/d.md", 2, 9, "refund opposite wording", [-1, 0, 0]);

test.after(async () => {
  await stub.close();
  for (const root of made) await removeWorkspace(root);
});

test("the query vector is fetched once and only once per search", async () => {
  const ws = await seeded([REFUND, UPTIME, ONBOARD]);
  const before = stub.embeds.length;
  stub.setEmbed(() => [[1, 0, 0]]);
  await searchKnowledge("annual refund clause", { rootDir: ws.root });
  const calls = stub.embeds.slice(before);
  assert.equal(calls.length, 1);
  assert.deepEqual(calls[0].body.input, ["annual refund clause"]);
  stub.setEmbed(null);
});

test("results carry the documented fields and nothing else", async () => {
  const ws = await seeded([REFUND]);
  stub.setEmbed(() => [[1, 0, 0]]);
  const hits = await searchKnowledge("refund", { rootDir: ws.root });
  assert.deepEqual(Object.keys(hits[0]), [
    "id",
    "source",
    "startLine",
    "endLine",
    "score",
    "vectorScore",
    "lexicalScore",
    "text",
  ]);
  assert.equal(hits[0].id, "docs/a.md#1");
  assert.equal(hits[0].text, "annual refund clause");
  stub.setEmbed(null);
});

test("the blend is 0.7 vector plus 0.3 lexical, rounded to four places", async () => {
  // query [0.6, 0.8, 0]: cosine 0.6 against REFUND, 0.8 against UPTIME, and each
  // chunk matches exactly one of the two query tokens. 0.7*0.8 + 0.3*0.5 = 0.71.
  const ws = await seeded([REFUND, UPTIME]);
  stub.setEmbed(() => [[0.6, 0.8, 0]]);
  const [top, second] = await searchKnowledge("uptime refund", { rootDir: ws.root });
  assert.equal(top.id, "docs/b.md#1");
  assert.equal(top.vectorScore, 0.8);
  assert.equal(top.lexicalScore, 0.5);
  assert.equal(top.score, 0.71);
  assert.equal(second.score, 0.57);
  stub.setEmbed(null);
});

test("a semantically opposite chunk loses to the aligned one even with identical keywords", async () => {
  const ws = await seeded([REFUND, ANTI]);
  stub.setEmbed(() => [[1, 0, 0]]);
  const hits = await searchKnowledge("refund", { rootDir: ws.root });
  assert.equal(hits[0].id, "docs/a.md#1");
  assert.equal(hits.at(-1).id, "docs/d.md#1");
  assert.ok(hits.at(-1).vectorScore < 0, "anti-parallel vectors score negative");
  stub.setEmbed(null);
});

test("lexical score reads the source path too, so a docs query hits every chunk", async () => {
  const ws = await seeded([REFUND, UPTIME, ONBOARD]);
  stub.setEmbed(() => [[0, 0, 0]]);
  const hits = await searchKnowledge("docs", { rootDir: ws.root });
  for (const h of hits) assert.equal(h.lexicalScore, 1);
  stub.setEmbed(null);
});

test("the default topK is 4", async () => {
  const many = Array.from({ length: 7 }, (_, i) =>
    chunk(`docs/m.md#${i + 1}`, "docs/m.md", i + 1, i + 2, `chunk ${i}`, [1, i, 0])
  );
  const ws = await seeded(many);
  stub.setEmbed(() => [[1, 0, 0]]);
  assert.equal((await searchKnowledge("chunk", { rootDir: ws.root })).length, 4);
  stub.setEmbed(null);
});

test("an explicit topK is honoured, including one larger than the index", async () => {
  const ws = await seeded([REFUND, UPTIME, ONBOARD]);
  stub.setEmbed(() => [[1, 0, 0]]);
  assert.equal((await searchKnowledge("refund", { topK: 2, rootDir: ws.root })).length, 2);
  assert.equal((await searchKnowledge("refund", { topK: 99, rootDir: ws.root })).length, 3);
  stub.setEmbed(null);
});

test("ties keep index order because the sort is stable", async () => {
  const twinA = chunk("docs/t.md#1", "docs/t.md", 1, 2, "refund clause", [1, 0, 0]);
  const twinB = chunk("docs/t.md#2", "docs/t.md", 3, 4, "refund clause", [1, 0, 0]);
  const ws = await seeded([twinB, twinA]);
  stub.setEmbed(() => [[1, 0, 0]]);
  const hits = await searchKnowledge("refund clause", { rootDir: ws.root });
  assert.deepEqual(hits.map((h) => h.id), ["docs/t.md#2", "docs/t.md#1"]);
  assert.equal(hits[0].score, hits[1].score);
  stub.setEmbed(null);
});

test("an unindexed workspace tells the caller to run index-docs", async () => {
  const ws = await makeWorkspace({ files: { "a.md": "a\n" } });
  made.push(ws.root);
  await assert.rejects(() => searchKnowledge("refund", { rootDir: ws.root }), (err) => {
    assert.equal(err.message, "No .agent/rag_index.json found. Run npm run index-docs first.");
    return true;
  });
});

test("an index that exists but holds no chunks reports the same way", async () => {
  const ws = await seeded([]);
  await assert.rejects(() => searchKnowledge("refund", { rootDir: ws.root }), /index-docs first/);
});

test("PIN: every search re-reads the index, so a rebuild takes effect immediately", async () => {
  const ws = await seeded([REFUND]);
  stub.setEmbed(() => [[1, 0, 0]]);
  assert.deepEqual((await searchKnowledge("refund", { rootDir: ws.root })).map((h) => h.id), [
    "docs/a.md#1",
  ]);
  await writeIndex(ws.root, { chunks: [UPTIME] });
  assert.deepEqual((await searchKnowledge("refund", { rootDir: ws.root })).map((h) => h.id), [
    "docs/b.md#1",
  ]);
  stub.setEmbed(null);
});

test("a corrupt index surfaces the parse error instead of the friendly hint", async () => {
  const ws = await makeWorkspace({ files: {} });
  made.push(ws.root);
  await fs.mkdir(path.join(ws.root, ".agent"), { recursive: true });
  await fs.writeFile(path.join(ws.root, ".agent", "rag_index.json"), "{oops", "utf8");
  await assert.rejects(() => searchKnowledge("refund", { rootDir: ws.root }), (err) => {
    assert.notEqual(err.message, "No .agent/rag_index.json found. Run npm run index-docs first.");
    return true;
  });
});
