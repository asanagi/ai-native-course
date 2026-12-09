// tests/3_server.test.js — Layer 3: the lesson 4.1 HTTP contract.
// The real src/server.js runs as a child process against a fixture workspace and
// the stub provider. Lesson 4.1 is still request/response JSON (SSE arrives in
// 4.2), so this layer pins the endpoints, source extraction and persistence.
import test, { before, after } from "node:test";
import assert from "node:assert/strict";
import { startStubLLM, toolCallMessage, toolCallsMessage } from "./helpers/stub_llm.js";
import { startFixtureServer } from "./helpers/server.js";
import { getJson, postJson } from "./helpers/http.js";

let stub;
let srv;

before(async () => {
  stub = await startStubLLM();
  srv = await startFixtureServer({ llmBaseUrl: stub.baseUrl });
});

after(async () => {
  await srv.stop();
  await stub.close();
});

test("GET / serves the studio page itself", async () => {
  const res = await fetch(`${srv.base}/`);
  const html = await res.text();
  assert.equal(res.status, 200);
  assert.match(res.headers.get("content-type"), /text\/html/);
  assert.ok(html.length > 1000, "the studio bundle looks truncated");
});

test("GET /api/state reports an unindexed knowledge base honestly", async () => {
  const { status, json } = await getJson(srv.base, "/api/state");
  assert.equal(status, 200);
  assert.ok(Array.isArray(json.memories) && Array.isArray(json.skills));
  assert.deepEqual(json.ragStats, { ready: false, chunkCount: 0, model: "" });
});

test("an empty session list self-heals by creating the first session", async () => {
  const { status, json } = await getJson(srv.base, "/api/sessions");
  assert.equal(status, 200);
  assert.equal(json.sessions.length, 1, "the first GET must seed exactly one session");
  assert.ok(json.sessions[0].id);
});

test("POST /api/sessions returns a 201 empty session shell", async () => {
  const { status, json } = await postJson(srv.base, "/api/sessions", {});
  assert.equal(status, 201);
  assert.equal(json.session.title, "New Session");
  assert.deepEqual(json.session.entries, []);
  assert.deepEqual(json.session.sources, []);
});

test("POST /api/chat without a message is a 400, not a crash", async () => {
  const { status, json } = await postJson(srv.base, "/api/chat", { sessionId: "empty-msg", message: "   " });
  assert.equal(status, 400);
  assert.equal(json.error, "Message is required");
});

test("a direct answer round-trips and persists as display entries", async () => {
  stub.setScript([{ role: "assistant", content: "The Pro plan is 29 dollars." }]);
  const { status, json } = await postJson(srv.base, "/api/chat", {
    sessionId: "plain",
    message: "What does Pro cost?",
  });
  assert.equal(status, 200);
  assert.equal(json.reply, "The Pro plan is 29 dollars.");
  assert.deepEqual(json.steps, [], "no tools means no steps");
  assert.equal(json.sessionId, "plain");
  // The session title comes from the first user message, so a persisted title
  // proves the turn really was written to disk.
  assert.equal(json.title, "What does Pro cost?");

  const loaded = await getJson(srv.base, "/api/sessions/plain");
  assert.equal(loaded.status, 200);
  assert.deepEqual(loaded.json.session.entries.map((e) => e.kind), ["user", "assistant"]);
});

test("tool traffic is reported as steps and the turn survives a reload", async () => {
  stub.setScript([
    toolCallMessage("read_file", { path: "docs/pricing.md" }, "call_read_1"),
    { role: "assistant", content: "Pricing confirmed." },
  ]);
  const { json } = await postJson(srv.base, "/api/chat", {
    sessionId: "steps",
    message: "Read the pricing doc",
  });
  assert.equal(json.steps.length, 1);
  assert.equal(json.steps[0].name, "read_file");
  assert.equal(json.steps[0].args, '{"path":"docs/pricing.md"}');
  assert.match(json.steps[0].output, /Pro plan costs 29 dollars/);
  // Sources are derived from tool output, which is what powers the citation pills.
  assert.deepEqual(
    json.sources.map((s) => [s.source, s.kind]),
    [["docs/pricing.md", "file"]]
  );
  assert.deepEqual(
    json.steps.map((s) => s.name),
    await getJson(srv.base, "/api/sessions/steps").then((r) =>
      r.json.session.entries.filter((e) => e.kind === "tool").map((e) => e.name)
    ),
    "the reloaded session must show the same tool steps"
  );
});

test("lexical search sources come from the matching file, not the prompt", async () => {
  stub.setScript([
    toolCallsMessage([
      ["search_files", { query: "uptime" }],
      ["search_files", { query: "nonexistent-token" }],
    ]),
    { role: "assistant", content: "Found the SLA clause." },
  ]);
  const { json } = await postJson(srv.base, "/api/chat", {
    sessionId: "lexical",
    message: "Where is the uptime clause?",
  });
  assert.deepEqual(
    json.sources.map((s) => [s.source, s.kind]),
    [["docs/sla.md", "lexical"]],
    "a no-match search must not invent a source"
  );
});

test("reset wipes history back to the system prompt", async () => {
  stub.setScript([{ role: "assistant", content: "noted" }]);
  await postJson(srv.base, "/api/chat", { sessionId: "reset-me", message: "remember this" });
  const reset = await postJson(srv.base, "/api/reset", { sessionId: "reset-me" });
  assert.equal(reset.status, 200);
  assert.equal(reset.json.ok, true);
  const loaded = await getJson(srv.base, "/api/sessions/reset-me");
  assert.equal(loaded.json.session.title, "New Session");
  assert.deepEqual(loaded.json.session.entries, []);
});

test("an unfixable loop becomes a clean 500 body, never a hung socket", async () => {
  stub.setScript((body) => toolCallMessage("get_local_time", {}, `call_loop_${body.messages.length}`));
  const { status, json } = await postJson(srv.base, "/api/chat", {
    sessionId: "runaway",
    message: "loop forever",
  });
  assert.equal(status, 500);
  assert.equal(json.error, "Agent reached maxSteps (8) without a final answer.");
});

test("unknown routes fall through to a plain 404", async () => {
  const res = await fetch(`${srv.base}/api/nope`);
  assert.equal(res.status, 404);
  assert.equal(await res.text(), "Not Found");
});
