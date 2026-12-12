// tests/2_extract_rag.test.js  (Layer 3 — lesson 3.5 delta: extractSources rag/file branches)
// extractSources() is module-private, so it is driven through GET /api/sessions/:id
// over seeded session files. Seeding keeps the tool output strings exactly under
// the test's control, which is also the reload path the lesson advertises.
import test, { before, after } from "node:test";
import assert from "node:assert/strict";
import { startStudio, toolStep } from "./helpers/studio.js";
import { startStubProvider } from "./helpers/stub_provider.js";

let stub;
let studio;
let seq = 0;

before(async () => {
  stub = await startStubProvider({ dims: 3 });
  studio = await startStudio({ llmBaseUrl: stub.baseUrl });
});

after(async () => {
  await studio?.stop();
  await stub?.close();
});

// Seed a session that contains the given tool steps and read back the extraction.
async function sourcesOf(steps, tail = "done") {
  const id = `s${++seq}`;
  await studio.seedSession({
    id,
    messages: [
      { role: "system", content: "sys" },
      { role: "user", content: "question" },
      ...steps,
      { role: "assistant", content: tail },
    ],
  });
  const res = await studio.get(`/api/sessions/${id}`);
  assert.equal(res.status, 200, JSON.stringify(res.json));
  return res.json.session.sources;
}

const hit = (over = {}) => ({
  id: "docs/billing-policy.md#1",
  source: "docs/billing-policy.md",
  startLine: 1,
  endLine: 10,
  text: "Early termination triggers a prorated reimbursement.",
  score: 0.5466,
  vectorScore: 0.6639,
  lexicalScore: 0.2727,
  ...over,
});

let callSeq = 0;
const rag = (output, callId = `c${++callSeq}`) =>
  toolStep(callId, "search_knowledge", { query: "refund" }, output);

test("a rag hit becomes exactly the six fields the drawer renders", async () => {
  const sources = await sourcesOf([rag(JSON.stringify([hit()], null, 2))]);
  assert.deepEqual(sources, [
    {
      id: "docs/billing-policy.md#L1-10",
      source: "docs/billing-policy.md",
      kind: "rag",
      range: "L1-10",
      score: 0.5466,
      snippet: "Early termination triggers a prorated reimbursement.",
    },
  ]);
  assert.deepEqual(Object.keys(sources[0]), ["id", "source", "kind", "range", "score", "snippet"]);
});

test("the card id is the lesson's pill label, source plus line range", async () => {
  const sources = await sourcesOf([rag(JSON.stringify([hit({ startLine: 6, endLine: 12 })]))]);
  assert.equal(sources[0].id, "docs/billing-policy.md#L6-12");
  assert.equal(sources[0].range, "L6-12");
});

test("every hit of a search gets its own card, in hit order", async () => {
  const hits = [
    hit({ source: "docs/a.md", startLine: 1, endLine: 10, score: 0.9 }),
    hit({ source: "docs/b.md", startLine: 6, endLine: 12, score: 0.5 }),
    hit({ source: "docs/c.md", startLine: 10, endLine: 16, score: 0.4 }),
  ];
  const sources = await sourcesOf([rag(JSON.stringify(hits))]);
  assert.deepEqual(
    sources.map((s) => s.id),
    ["docs/a.md#L1-10", "docs/b.md#L6-12", "docs/c.md#L10-16"]
  );
  assert.deepEqual(sources.map((s) => s.score), [0.9, 0.5, 0.4]);
});

test("the same chunk retrieved twice stays one card, with the newest text", async () => {
  const sources = await sourcesOf([
    rag(JSON.stringify([hit({ text: "first wording" })]), "dup1"),
    rag(JSON.stringify([hit({ text: "second wording" })]), "dup2"),
  ]);
  assert.equal(sources.length, 1);
  assert.equal(sources[0].snippet, "second wording");
});

test("one file at two line ranges is two separate cards", async () => {
  const sources = await sourcesOf([
    rag(JSON.stringify([hit({ startLine: 1, endLine: 10 })])),
    rag(JSON.stringify([hit({ startLine: 7, endLine: 16, text: "overlap window" })])),
  ]);
  assert.deepEqual(sources.map((s) => s.range), ["L1-10", "L7-16"]);
  assert.ok(sources.every((s) => s.source === "docs/billing-policy.md"));
});

test("the blended score is handed through untouched, including a zero", async () => {
  const sources = await sourcesOf([
    rag(JSON.stringify([hit({ score: 0 })])),
    rag(JSON.stringify([hit({ source: "docs/z.md", score: null })]), "z"),
  ]);
  assert.equal(sources[0].score, 0);
  assert.equal(sources[1].score, null);
});

test("a hit without text yields an empty snippet rather than undefined", async () => {
  const bare = { source: "docs/x.md", startLine: 2, endLine: 4 };
  const sources = await sourcesOf([rag(JSON.stringify([bare]))]);
  assert.equal(sources[0].snippet, "");
  assert.equal(sources[0].id, "docs/x.md#L2-4");
});

test("PIN: line numbers are interpolated blind, so a bad hit yields an undefined range", async () => {
  const sources = await sourcesOf([rag(JSON.stringify([{ source: "docs/x.md" }]))]);
  assert.equal(sources[0].id, "docs/x.md#Lundefined-undefined");
  assert.equal(sources[0].range, "Lundefined-undefined");
});

test("a tool error in the output is skipped silently, not surfaced as a source", async () => {
  const sources = await sourcesOf([
    rag("Tool Error (search_knowledge): No .agent/rag_index.json found. Run npm run index-docs first."),
  ]);
  assert.deepEqual(sources, []);
});

test("an empty or absent output parses as zero hits", async () => {
  assert.deepEqual(await sourcesOf([rag("")]), []);
  assert.deepEqual(await sourcesOf([rag("[]")]), []);
});

test("PIN: a non-array json payload is swallowed by the same catch", async () => {
  assert.deepEqual(await sourcesOf([rag(JSON.stringify({ score: 1 }))]), []);
  // An array holding a bare string still enters the loop, and a string has no
  // source or line fields, so the card id is built from undefined.
  const sources = await sourcesOf([rag(JSON.stringify(["just a string"]))]);
  assert.equal(sources[0].id, "undefined#Lundefined-undefined");
});

test("PIN: only tool entries are mined - an assistant citation is not a source", async () => {
  const sources = await sourcesOf([], "Read [Source: docs/billing-policy.md#L1-10] for details.");
  assert.deepEqual(sources, []);
});

test("read_file yields a file card keyed on the requested path", async () => {
  const sources = await sourcesOf([
    toolStep("r1", "read_file", { path: "docs/billing-policy.md" }, "# Billing Policy\nClause 30 applies."),
  ]);
  assert.deepEqual(sources, [
    {
      id: "docs/billing-policy.md",
      source: "docs/billing-policy.md",
      kind: "file",
      range: "file",
      score: null,
      snippet: "# Billing Policy\nClause 30 applies.",
    },
  ]);
});

test("read_file reads the path out of the call arguments, not the output", async () => {
  const noArgs = toolStep("r2", "read_file", {}, "# content anyway");
  const brokenArgs = toolStep("r3", "read_file", null, "# more");
  brokenArgs[0].tool_calls[0].function.arguments = "{not json";
  assert.deepEqual(await sourcesOf([noArgs]), []);
  assert.deepEqual(await sourcesOf([brokenArgs]), []);
});

test("a file snippet is capped at 600 characters for the card", async () => {
  const sources = await sourcesOf([
    toolStep("r4", "read_file", { path: "docs/long.md" }, "L".repeat(900)),
  ]);
  assert.equal(sources[0].snippet, "L".repeat(600));
});

test("rag and file cards coexist and keep their step order", async () => {
  const sources = await sourcesOf([
    toolStep("m1", "read_file", { path: "docs/a.md" }, "file body"),
    rag(JSON.stringify([hit({ source: "docs/b.md" })]), "m2"),
  ]);
  assert.deepEqual(sources.map((s) => s.kind), ["file", "rag"]);
});
