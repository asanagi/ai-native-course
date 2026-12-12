// tests/3_tool_surface.test.js  (Layer 2/3 — lesson 3.3 delta: the search_knowledge tool)
// tools.js snapshots WORKSPACE = process.cwd() at import, but searchKnowledge()
// resolves its rootDir from process.cwd() per call, so a test can chdir to swap the
// knowledge base without re-importing anything.
import test from "node:test";
import assert from "node:assert/strict";
import { makeWorkspace, writeIndex, removeWorkspace } from "./helpers/workspace.js";
import { startStubProvider } from "./helpers/stub_provider.js";

const stub = await startStubProvider({ dims: 3 });
process.env.LLM_BASE_URL = stub.baseUrl;
process.env.LLM_API_KEY = "sk-test-123";
process.env.LLM_MODEL = "stub-chat";

const prevCwd = process.cwd();
const ws = await makeWorkspace({ realDocs: true });
const bare = await makeWorkspace({ files: { "note.md": "nothing indexed here\n" } });
const TWELVE = Array.from({ length: 12 }, (_, i) => ({
  id: `docs/m.md#${i + 1}`,
  source: "docs/m.md",
  startLine: i + 1,
  endLine: i + 2,
  text: `refund clause number ${i + 1}`,
  embedding: [1, i, 0],
}));
await writeIndex(ws.root, { chunks: TWELVE });
process.chdir(ws.root);
const { TOOL_DEFINITIONS, executeTool } = await import("../src/tools.js");

test.after(async () => {
  process.chdir(prevCwd);
  await stub.close();
  await removeWorkspace(ws.root);
  await removeWorkspace(bare.root);
});

test("search_knowledge is advertised alongside search_files for model-side routing", () => {
  assert.deepEqual(
    TOOL_DEFINITIONS.map((t) => t.function.name),
    [
      "list_dir",
      "read_file",
      "search_files",
      "search_knowledge",
      "get_local_time",
      "save_memory",
      "recall_memories",
      "load_skill",
    ]
  );
});

test("its schema requires only query and offers an optional numeric topK", () => {
  const fn = TOOL_DEFINITIONS.find((t) => t.function.name === "search_knowledge").function;
  assert.deepEqual(fn.parameters.required, ["query"]);
  assert.deepEqual(Object.keys(fn.parameters.properties), ["query", "topK"]);
  assert.equal(fn.parameters.properties.query.type, "string");
  assert.equal(fn.parameters.properties.topK.type, "number");
  assert.match(fn.description, /Hybrid semantic \+ keyword RAG search/);
  assert.match(fn.description, /\.agent\/rag_index\.json/);
});

test("a call returns the ranked chunks as pretty-printed JSON text", async () => {
  stub.setEmbed(() => [[1, 0, 0]]);
  const raw = await executeTool("search_knowledge", { query: "refund" });
  assert.ok(raw.startsWith("[\n  {"), "output is JSON.stringify(hits, null, 2)");
  const hits = JSON.parse(raw);
  assert.ok(hits.length > 0 && hits.length <= 4, "default topK of 4 applies");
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
  assert.match(hits[0].text, /refund clause number/);
  stub.setEmbed(null);
});

test("topK is capped at 8 no matter how large the model asks", async () => {
  stub.setEmbed(() => [[1, 0, 0]]);
  const hits = JSON.parse(await executeTool("search_knowledge", { query: "refund", topK: 99 }));
  assert.equal(hits.length, 8);
  stub.setEmbed(null);
});

test("PIN: topK 0 or a non-numeric topK silently becomes 4", async () => {
  stub.setEmbed(() => [[1, 0, 0]]);
  for (const topK of [0, "abc", null, undefined, ""]) {
    const hits = JSON.parse(await executeTool("search_knowledge", { query: "refund", topK }));
    assert.equal(hits.length, 4, `topK ${JSON.stringify(topK)} should fall back to 4`);
  }
  stub.setEmbed(null);
});

test("PIN: a negative topK is not clamped, so slice() returns everything but the last rows", async () => {
  stub.setEmbed(() => [[1, 0, 0]]);
  const hits = JSON.parse(await executeTool("search_knowledge", { query: "refund", topK: -2 }));
  assert.equal(hits.length, 10, "12 chunks minus the 2 dropped from the tail");
  stub.setEmbed(null);
});

test("PIN: an empty query is accepted and still returns ranked chunks", async () => {
  stub.setEmbed(() => [[1, 0, 0]]);
  const hits = JSON.parse(await executeTool("search_knowledge", { query: "" }));
  assert.equal(hits.length, 4);
  stub.setEmbed(null);
  // search_files rejects the same input, which is the routing contrast the lesson
  // draws between exact-token and conceptual lookups.
  assert.match(await executeTool("search_files", { query: "" }), /requires a non-empty query/);
});

test("an unindexed workspace reports the run npm run index-docs hint as a tool error", async () => {
  process.chdir(bare.root);
  const out = await executeTool("search_knowledge", { query: "refund" });
  process.chdir(ws.root);
  assert.equal(
    out,
    'Tool Error (search_knowledge): No .agent/rag_index.json found. Run npm run index-docs first.'
  );
});

test("a broken argument is reported by name and never throws at the agent loop", async () => {
  const out = await executeTool("search_knowledge", { topK: 3 });
  assert.match(out, /^Tool Error \(search_knowledge\): /);
});

test("the context guidance tells the model when to pick search_knowledge", async () => {
  const { buildSystemPrompt } = await import("../src/context.js");
  const prompt = (await buildSystemPrompt()).content;
  assert.match(prompt, /Use search_knowledge for conceptual docs, policies, or how-to questions\./);
  assert.match(prompt, /search_files/);
});
