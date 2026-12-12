// tests/3_server.test.js — Layer 3: lesson 3.1's HTTP surface.
// src/server.js is byte-identical through 3.4, so this is the baseline the RAG and
// web lessons inherit: JSON-only /api/chat (no SSE yet), the steps array the studio
// renders, session self-healing, and the error contract. It also pins which keys do
// not exist yet — sources and ragStats only show up in lesson 3.5.
import test, { before, after } from "node:test";
import assert from "node:assert/strict";
import { startStubLLM, toolCallMessage } from "./helpers/stub_llm.js";
import { startFixtureServer } from "./helpers/server.js";
import { getJson, postJson, getText } from "./helpers/http.js";

const FINAL = { role: "assistant", content: "Answered." };

let stub;
let srv;
let prevCwd;

before(async () => {
  prevCwd = process.cwd();
  stub = await startStubLLM();
  srv = await startFixtureServer({ llmBaseUrl: stub.baseUrl });
});

after(async () => {
  process.chdir(prevCwd);
  await srv.stop();
  await stub.close();
});

test("GET / serves the studio page itself", async () => {
  const res = await getText(srv.base, "/");
  assert.equal(res.status, 200);
  assert.match(res.headers.get("content-type"), /text\/html/);
  assert.match(res.text, /<html/i);
});

test("GET /api/state reports memories and skills, nothing RAG-related yet", async () => {
  const { json } = await getJson(srv.base, "/api/state");
  assert.deepEqual(json.memories, [], "a fresh workspace has no saved memories");
  assert.deepEqual(
    json.skills.map((s) => s.name),
    ["migration-check", "security-audit"]
  );
  assert.equal("ragStats" in json, false, "PIN: /api/state gains ragStats in lesson 3.5");
});

test("an empty session list self-heals by creating the first session", async () => {
  const { json } = await getJson(srv.base, "/api/sessions");
  assert.equal(json.sessions.length, 1);
  assert.equal(json.sessions[0].title, "New Session");
  assert.equal(json.sessions[0].turns, 0);
  // Calling it again must not pile up duplicates.
  const again = await getJson(srv.base, "/api/sessions");
  assert.equal(again.json.sessions.length, 1);
});

test("POST /api/sessions returns a 201 empty shell without sources", async () => {
  const res = await postJson(srv.base, "/api/sessions", {});
  assert.equal(res.status, 201);
  assert.equal(res.json.session.entries.length, 0);
  assert.equal("sources" in res.json.session, false, "PIN: sources arrive with lesson 3.5");
});

test("POST /api/chat without a message is a 400, not a crash", async () => {
  const blank = await postJson(srv.base, "/api/chat", { sessionId: "c3-blank", message: "   " });
  assert.equal(blank.status, 400);
  assert.deepEqual(blank.json, { error: "Message is required" });
});

test("a direct answer round-trips, titles itself and persists", async () => {
  stub.setScript([FINAL]);
  const res = await postJson(srv.base, "/api/chat", {
    sessionId: "c3-basic",
    message: "What is the refund clause?",
  });
  assert.equal(res.status, 200);
  assert.equal(res.json.reply, "Answered.");
  assert.deepEqual(res.json.steps, []);
  assert.equal(res.json.title, "What is the refund clause?", "title comes from the first question");

  const loaded = await getJson(srv.base, "/api/sessions/c3-basic");
  assert.deepEqual(
    loaded.json.session.entries.map((e) => e.kind),
    ["user", "assistant"]
  );
});

test("tool traffic is reported as steps with name, args and output", async () => {
  stub.setScript([toolCallMessage("search_files", { query: "CLAUSE-REF-30" }), FINAL]);
  const res = await postJson(srv.base, "/api/chat", {
    sessionId: "c3-steps",
    message: "Where is CLAUSE-REF-30 defined?",
  });
  assert.equal(res.status, 200);
  assert.equal(res.json.steps.length, 1);
  const [step] = res.json.steps;
  assert.equal(step.name, "search_files");
  assert.deepEqual(JSON.parse(step.args), { query: "CLAUSE-REF-30" });
  assert.match(step.output, /docs\/billing-policy\.md:3: ## `CLAUSE-REF-30`/);
});

test("a tool turn survives a reload as a display entry", async () => {
  stub.setScript([toolCallMessage("search_files", { query: "SKU-ENT-99", maxResults: 3 }), FINAL]);
  await postJson(srv.base, "/api/chat", { sessionId: "c3-reload", message: "Which plans mention SKU-ENT-99?" });

  const loaded = await getJson(srv.base, "/api/sessions/c3-reload");
  const entries = loaded.json.session.entries;
  assert.deepEqual(
    entries.map((e) => e.kind),
    ["user", "tool", "assistant"]
  );
  assert.equal(entries[1].name, "search_files");
  assert.equal(entries[1].output.split("\n").length, 3, "maxResults reached the persisted entry");
});

test("load_skill marks the session as having loaded it", async () => {
  stub.setScript([toolCallMessage("load_skill", { name: "security-audit" }), FINAL]);
  const res = await postJson(srv.base, "/api/chat", {
    sessionId: "c3-skill",
    message: "audit our auth flow",
  });
  assert.deepEqual(res.json.loadedSkills, ["security-audit"]);
  assert.match(res.json.steps[0].output, /"found": true/);

  const loaded = await getJson(srv.base, "/api/sessions/c3-skill");
  assert.deepEqual(loaded.json.session.loadedSkills, ["security-audit"]);
});

test("a memory saved inside a turn shows up in /api/state", async () => {
  stub.setScript([toolCallMessage("save_memory", { key: "srv_fact", value: "ports are local" }), FINAL]);
  await postJson(srv.base, "/api/chat", { sessionId: "c3-mem", message: "remember the port rule" });
  const { json } = await getJson(srv.base, "/api/state");
  assert.equal(json.memories.length, 1);
  assert.equal(json.memories[0].key, "srv_fact");
  assert.equal(json.memories[0].value, "ports are local");
});

test("reset wipes history back to the system prompt", async () => {
  stub.setScript([FINAL]);
  await postJson(srv.base, "/api/chat", { sessionId: "c3-reset", message: "first question" });
  const reset = await postJson(srv.base, "/api/reset", { sessionId: "c3-reset" });
  assert.equal(reset.status, 200);
  assert.equal(reset.json.ok, true);

  const loaded = await getJson(srv.base, "/api/sessions/c3-reset");
  assert.deepEqual(loaded.json.session.entries, []);
  assert.equal(loaded.json.session.title, "New Session");
  assert.deepEqual(loaded.json.session.loadedSkills, []);
});

test("an unfixable loop becomes a clean 500 body, never a hung socket", async () => {
  stub.setScript(() => toolCallMessage("search_files", { query: "SKU-ENT-99" }));
  const res = await postJson(srv.base, "/api/chat", {
    sessionId: "c3-loop",
    message: "loop until the budget runs out",
  });
  assert.equal(res.status, 500);
  assert.match(res.json.error, /Agent reached maxSteps \(8\) without a final answer\./);

  // The socket is reusable: the next request must still be served.
  stub.setScript([FINAL]);
  const next = await postJson(srv.base, "/api/chat", { sessionId: "c3-loop", message: "still alive?" });
  assert.equal(next.status, 200);
});

test("an unknown route falls through to a plain 404", async () => {
  const res = await getText(srv.base, "/api/nope");
  assert.equal(res.status, 404);
  assert.equal(res.text, "Not Found");
});
