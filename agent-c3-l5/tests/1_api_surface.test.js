// tests/1_api_surface.test.js  (Layer 3 — lesson 3.5 delta: the cited-knowledge API)
// The real src/server.js runs as a child process against a fixture workspace, so
// every assertion below is about the JSON the browser actually receives:
// ragStats on /api/state, sources on the session and chat routes.
import test, { before, after } from "node:test";
import assert from "node:assert/strict";
import { startStudio, toolStep } from "./helpers/studio.js";
import { startStubProvider, toolCallMessage } from "./helpers/stub_provider.js";

const RAG_HITS =
  JSON.stringify(
    [
      {
        id: "docs/billing-policy.md#1",
        source: "docs/billing-policy.md",
        startLine: 1,
        endLine: 10,
        text: "Early termination triggers a prorated reimbursement.",
        score: 0.5466,
        vectorScore: 0.6639,
        lexicalScore: 0.2727,
      },
    ],
    null,
    2
  );

let stub;
let studio;

before(async () => {
  stub = await startStubProvider({ dims: 3 });
  studio = await startStudio({ llmBaseUrl: stub.baseUrl, sessions: [
    {
      id: "seeded",
      messages: [
        { role: "system", content: "sys" },
        { role: "user", content: "refund policy?" },
        ...toolStep("c1", "search_knowledge", { query: "refund" }, RAG_HITS),
        { role: "assistant", content: "Prorated [Source: docs/billing-policy.md#L1-10]." },
      ],
    },
  ] });
});

after(async () => {
  await studio?.stop();
  await stub?.close();
});

test("the studio announces the cited-knowledge banner on boot", () => {
  const line = studio.stdout.join("");
  assert.match(line, /^Cited Knowledge Studio running at http:\/\/127\.0\.0\.1:\d+$/m);
  assert.equal(studio.stderr.join(""), "", "server logged to stderr");
});

test("GET / still serves the studio page that owns the source drawer", async () => {
  const res = await studio.get("/");
  assert.equal(res.status, 200);
  assert.match(res.headers.get("content-type"), /text\/html/);
  assert.ok(res.text.includes("Retrieved Sources"));
  assert.ok(res.text.includes('id="sourceList"'));
});

test("an unindexed workspace reports ragStats as not ready", async () => {
  const res = await studio.get("/api/state");
  assert.equal(res.status, 200);
  assert.deepEqual(res.json.ragStats, { ready: false, chunkCount: 0, model: "" });
});

test("the state payload keeps its old keys and gains ragStats", async () => {
  const res = await studio.get("/api/state");
  assert.deepEqual(Object.keys(res.json), ["memories", "skills", "ragStats"]);
});

test("ragStats follows the index file, not the boot moment", async () => {
  await studio.writeIndex({
    chunks: [
      { id: "docs/a.md#1", source: "docs/a.md", startLine: 1, endLine: 6, text: "one", embedding: [1, 0, 0] },
      { id: "docs/a.md#2", source: "docs/a.md", startLine: 5, endLine: 9, text: "two", embedding: [0, 1, 0] },
    ],
    dims: 3,
    model: "stub-embed-1",
  });
  const res = await studio.get("/api/state");
  assert.deepEqual(res.json.ragStats, { ready: true, chunkCount: 2, model: "stub-embed-1" });
});

test("a fresh session starts with an empty source list for the drawer", async () => {
  const res = await studio.post("/api/sessions", {});
  assert.equal(res.status, 201);
  assert.deepEqual(res.json.session.entries, []);
  assert.deepEqual(res.json.session.sources, []);
});

test("GET /api/sessions/:id extracts sources from the saved tool turn", async () => {
  const res = await studio.get("/api/sessions/seeded");
  assert.equal(res.status, 200);
  assert.deepEqual(res.json.session.sources, [
    {
      id: "docs/billing-policy.md#L1-10",
      source: "docs/billing-policy.md",
      kind: "rag",
      range: "L1-10",
      score: 0.5466,
      snippet: "Early termination triggers a prorated reimbursement.",
    },
  ]);
});

test("POST /api/chat answers with sources and ragStats between reply and memories", async () => {
  stub.setChat([
    toolCallMessage("search_knowledge", { query: "cancel early" }),
    { role: "assistant", content: "Prorated [Source: docs/billing-policy.md#L1-10]." },
  ]);
  const res = await studio.post("/api/chat", { sessionId: "chatturn", message: "cancel early?" });
  assert.equal(res.status, 200);
  assert.deepEqual(Object.keys(res.json), [
    "sessionId",
    "title",
    "loadedSkills",
    "steps",
    "reply",
    "sources",
    "ragStats",
    "memories",
    "skills",
    "sessions",
  ]);
  assert.equal(res.json.reply, "Prorated [Source: docs/billing-policy.md#L1-10].");
  assert.equal(res.json.sources[0].kind, "rag");
  assert.deepEqual(res.json.ragStats, { ready: true, chunkCount: 2, model: "stub-embed-1" });
});

test("a turn with no retrieval leaves the drawer empty", async () => {
  stub.setChat([{ role: "assistant", content: "No tools needed here." }]);
  const res = await studio.post("/api/chat", { sessionId: "plain", message: "hello" });
  assert.equal(res.status, 200);
  assert.deepEqual(res.json.sources, []);
  assert.deepEqual(res.json.steps, []);
});

test("an empty message is rejected before the agent runs", async () => {
  const callsBefore = stub.chats.length;
  const res = await studio.post("/api/chat", { sessionId: "blank", message: "   " });
  assert.equal(res.status, 400);
  assert.deepEqual(res.json, { error: "Message is required" });
  assert.equal(stub.chats.length, callsBefore, "the provider must not be consulted");
});

test("PIN: the new routes are POST-only, so a GET on /api/chat is a plain 404", async () => {
  const res = await studio.get("/api/chat");
  assert.equal(res.status, 404);
  assert.equal(res.text, "Not Found");
  const unknown = await studio.get("/api/sources");
  assert.equal(unknown.status, 404);
});
