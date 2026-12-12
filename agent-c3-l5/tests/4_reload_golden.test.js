// tests/4_reload_golden.test.js  (Layer 3+ — lesson 3.5 claims: F5 safety & the 16-chunk badge)
// Two claims get checked here: sources must survive a browser reload because they
// are re-extracted from stored tool messages, and the studio header has to read
// "RAG: 16 chunks" for the shipped docs/ corpus. Both run against the real server.
import test, { before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";
import { startStudio, toolStep } from "./helpers/studio.js";
import { startStubProvider, toolCallMessage } from "./helpers/stub_provider.js";
import { PKG_ROOT } from "./helpers/workspace.js";
import { chunkText, collectIndexFiles } from "../src/rag.js";

let stub;
let studio;

before(async () => {
  stub = await startStubProvider({ dims: 3 });
  studio = await startStudio({ llmBaseUrl: stub.baseUrl });
});

after(async () => {
  await studio?.stop();
  await stub?.close();
});

const BILLING_HIT = {
  id: "docs/billing-policy.md#1",
  source: "docs/billing-policy.md",
  startLine: 1,
  endLine: 10,
  text: "Annual plans are billed upfront. Early cancellation is governed by CLAUSE-REF-30.",
  score: 0.5466,
  vectorScore: 0.6639,
  lexicalScore: 0.2727,
};

test("the header badge counts the shipped corpus at the lesson's 16 chunks", async () => {
  const files = await collectIndexFiles(PKG_ROOT);
  const chunks = [];
  for (const rel of files) {
    const text = await fs.readFile(path.join(PKG_ROOT, rel), "utf8");
    chunks.push(...chunkText(text).map((c, i) => ({ ...c, id: `${rel}#${i + 1}`, source: rel, embedding: [1, 0, 0] })));
  }
  assert.equal(files.length, 6, "the lesson speaks about six documents");
  assert.equal(chunks.length, 16, "the lesson badge reads RAG: 16 chunks");
  await studio.writeIndex({ chunks, dims: 3, model: "gemini-embedding-001" });
  const res = await studio.get("/api/state");
  assert.equal(res.json.ragStats.chunkCount, 16);
  assert.equal(res.json.ragStats.ready, true);
});

test("the billing chunk the lesson cites is the card id the studio links to", async () => {
  const sources = await sourcesWith([
    toolStep("k1", "search_knowledge", { query: "cancel early" }, JSON.stringify([BILLING_HIT], null, 2)),
  ]);
  assert.equal(sources[0].id, "docs/billing-policy.md#L1-10");
  assert.equal(sources[0].snippet, BILLING_HIT.text);
});

test("sources come back identical after a reload of the same session", async () => {
  stub.setChat([
    toolCallMessage("search_knowledge", { query: "cancel early" }),
    { role: "assistant", content: "Prorated reimbursement [Source: docs/billing-policy.md#L1-10]." },
  ]);
  const chat = await studio.post("/api/chat", { sessionId: "reload", message: "cancel early?" });
  assert.equal(chat.status, 200);
  assert.ok(chat.json.sources.length > 0, "the turn must produce at least one source card");
  const reloaded = await studio.get("/api/sessions/reload");
  assert.deepEqual(reloaded.json.session.sources, chat.json.sources);
  assert.equal(reloaded.json.session.entries.length, chat.json.steps.length + 2);
});

test("PIN: sources are derived on read, so the session file never stores them", async () => {
  const stored = await studio.readSession("reload");
  assert.equal(stored.sources, undefined, "the drawer state must not be cached on disk");
  const raw = await fs.readFile(path.join(studio.root, ".agent", "sessions", "reload.json"), "utf8");
  assert.ok(raw.includes('"tool_calls"'), "the reload path depends on stored tool messages");
  assert.ok(!raw.includes('"sources"'));
});

test("a reset empties the drawer along with the transcript", async () => {
  const res = await studio.post("/api/reset", { sessionId: "reload" });
  assert.equal(res.status, 200);
  assert.deepEqual(res.json, { ok: true, sessionId: "reload" });
  const reopened = await studio.get("/api/sessions/reload");
  assert.deepEqual(reopened.json.session.sources, []);
  assert.deepEqual(reopened.json.session.entries, []);
});

test("an unknown session id is created on the fly rather than failing", async () => {
  const res = await studio.get("/api/sessions/never-seen");
  assert.equal(res.status, 200);
  assert.deepEqual(res.json.session.sources, []);
  assert.equal(res.json.session.id, "never-seen");
});

test("the chat response's sources match what the next reload will show", async () => {
  stub.setChat([
    toolCallMessage("search_files", { query: "CLAUSE-REF-30" }),
    { role: "assistant", content: "Defined in billing policy [Source: docs/billing-policy.md]." },
  ]);
  const chat = await studio.post("/api/chat", { sessionId: "lex", message: "where is CLAUSE-REF-30?" });
  assert.equal(chat.json.sources[0].kind, "lexical");
  const reloaded = await studio.get("/api/sessions/lex");
  assert.deepEqual(reloaded.json.session.sources, chat.json.sources);
});

test("lesson 3.5 rewrites the routing rule to prefer the index", async () => {
  const res = await studio.get("/api/state");
  assert.equal(res.status, 200);
  // context.js is loaded by the server child, so the wording is checked through
  // a fresh import of the same module the server calls.
  const { buildSystemPrompt } = await import("../src/context.js");
  const prompt = (await buildSystemPrompt(PKG_ROOT)).content;
  assert.ok(
    prompt.includes(
      "Use search_knowledge (preferred over search_files or read_file) for conceptual docs, policies, or paraphrased how-to questions."
    ),
    "the preference rule is missing"
  );
  assert.ok(
    prompt.includes("Use search_files only for exact clause IDs, SKUs, form codes, or literal strings inside docs/."),
    "the narrowed lexical rule is missing"
  );
  assert.ok(prompt.includes("Cite every retrieved fact inline as [Source: path_or_url]."));
});

async function sourcesWith(steps, id = `g${Math.random().toString(36).slice(2, 8)}`) {
  await studio.seedSession({
    id,
    messages: [
      { role: "system", content: "sys" },
      { role: "user", content: "q" },
      ...steps,
      { role: "assistant", content: "a" },
    ],
  });
  const res = await studio.get(`/api/sessions/${id}`);
  return res.json.session.sources;
}
