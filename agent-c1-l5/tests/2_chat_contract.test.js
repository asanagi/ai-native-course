// tests/2_chat_contract.test.js  (Layer 2 — GET /api/chat against the stub provider)
// The route's whole job is to turn runAgentTurn's onEvent stream into the { steps, reply } body the
// page consumes, so every assertion here is made on the real JSON a browser would receive.
import test, { before, after } from "node:test";
import assert from "node:assert/strict";
import { makeWorkspace, removeWorkspace } from "./helpers/workspace.js";
import { startStubLLM, chat, toolCallMessage, toolCallsMessage } from "./helpers/stub_llm.js";
import { startServer } from "./helpers/serve.js";

const stub = await startStubLLM();
let ws;
let srv;

// One server for the whole file, because the conversation state under test lives in the process.
async function fresh(script) {
  await srv.post("/api/reset");
  stub.reset();
  stub.setScript(script);
}

before(async () => {
  ws = await makeWorkspace();
  srv = await startServer({ ws, stub });
});
after(async () => {
  if (srv) await srv.stop();
  await removeWorkspace(ws.root);
  await stub.close();
});

test("a plain answer is exactly { steps, reply }", async () => {
  await fresh([chat("Nothing to inspect here.")]);
  const res = await srv.get("/api/chat?message=hello");
  assert.equal(res.status, 200);
  assert.equal(res.contentType, "application/json");
  assert.deepEqual(Object.keys(res.json), ["steps", "reply"]);
  assert.deepEqual(res.json, { steps: [], reply: "Nothing to inspect here." });
});

test("the prompt is trimmed and the system persona comes from the server, not the page", async () => {
  await fresh([chat("ok")]);
  await srv.get("/api/chat?message=%20%20deep%20question%20%20");
  const msgs = stub.requests[0].body.messages;
  assert.deepEqual(msgs.map((m) => m.role), ["system", "user"]);
  assert.equal(msgs[0].content, "You are a local Node.js engineering assistant served via a local web UI. Use tools whenever inspecting workspace files or checking local time.");
  assert.equal(msgs[1].content, "deep question");
});

test("non-ASCII and reserved query characters survive the query string", async () => {
  await fresh([chat("ok")]);
  const tricky = "a&b=c/d 中文 \u00e9 #hash";
  await srv.get(`/api/chat?message=${encodeURIComponent(tricky)}`);
  assert.equal(stub.requests[0].body.messages[1].content, tricky);
});

test("the provider gets the model, the key and the same three tools as the CLI", async () => {
  await fresh([chat("ok")]);
  await srv.get("/api/chat?message=hi");
  const req = stub.requests[0];
  assert.equal(req.body.model, "stub-chat");
  assert.equal(req.headers.authorization, "Bearer sk-test-123");
  assert.deepEqual(req.body.tools.map((t) => t.function.name), ["list_dir", "read_file", "get_local_time"]);
});

test("one tool call becomes one step carrying its observation", async () => {
  await fresh([toolCallMessage("list_dir", { path: "src" }, "s1"), chat("Three files in src/.")]);
  const { json } = await srv.get("/api/chat?message=list%20src");
  assert.equal(json.steps.length, 1);
  assert.deepEqual(Object.keys(json.steps[0]), ["name", "args", "output"]);
  assert.equal(json.steps[0].name, "list_dir");
  assert.ok(json.steps[0].output.split("\n").includes("agent.js"), json.steps[0].output);
  assert.equal(json.reply, "Three files in src/.");
});

test("PIN: step.args is the raw JSON string from the model, not a parsed object", async () => {
  // agent.js forwards call.function.arguments verbatim, so an API consumer has to JSON.parse it and
  // the page can only get a sensible card because template interpolation happens to print it well.
  await fresh([toolCallMessage("read_file", { path: "package.json" }, "s2"), chat("done")]);
  const { json } = await srv.get("/api/chat?message=read%20it");
  assert.equal(typeof json.steps[0].args, "string");
  assert.equal(json.steps[0].args, '{"path":"package.json"}');
  assert.deepEqual(JSON.parse(json.steps[0].args), { path: "package.json" });
});

test("steps come back in call order, one per tool call", async () => {
  await fresh([
    toolCallMessage("list_dir", { path: "." }, "o1"),
    toolCallMessage("read_file", { path: "README.md" }, "o2"),
    chat("Read it all."),
  ]);
  const { json } = await srv.get("/api/chat?message=go");
  assert.deepEqual(json.steps.map((s) => s.name), ["list_dir", "read_file"]);
  assert.ok(json.steps[1].output.includes("Lesson"), json.steps[1].output.slice(0, 80));
  assert.equal(stub.requests.length, 3);
});

test("two tool calls inside one assistant message still yield two filled steps", async () => {
  await fresh([
    toolCallsMessage([["list_dir", { path: "src" }], ["list_dir", { path: "public" }]]),
    chat("Both listed."),
  ]);
  const { json } = await srv.get("/api/chat?message=two");
  assert.equal(json.steps.length, 2);
  assert.ok(json.steps[0].output.includes("server.js"), json.steps[0].output);
  assert.ok(json.steps[1].output.includes("index.html"), json.steps[1].output);
});

test("an unknown tool is reported inside the step, not as an HTTP error", async () => {
  await fresh([toolCallMessage("fetch_url", { url: "https://example.com" }, "u1"), chat("I improvised.")]);
  const res = await srv.get("/api/chat?message=fetch%20something");
  assert.equal(res.status, 200);
  assert.match(res.json.steps[0].output, /^Tool Error: Unknown tool "fetch_url"/, res.json.steps[0].output);
});

test("a tool failure is delivered as an observation and the turn continues", async () => {
  await fresh([toolCallMessage("read_file", { path: "nope.txt" }, "e1"), chat("That file is missing.")]);
  const { json } = await srv.get("/api/chat?message=read%20nope");
  assert.match(json.steps[0].output, /^Tool Error \(read_file\): ENOENT/, json.steps[0].output);
  assert.equal(json.reply, "That file is missing.");
});

test("PIN: the default budget is eight steps, and blowing it is a 500 with the loop's own message", async () => {
  await fresh(() => toolCallMessage("list_dir", { path: "." }, "loop"));
  const res = await srv.get("/api/chat?message=loop%20forever");
  assert.equal(res.status, 500);
  assert.deepEqual(res.json, { error: "Agent reached maxSteps (8) without a final answer." });
  assert.equal(stub.requests.length, 8);
});

test("PIN: an abandoned turn leaves its tool traffic in the transcript", async () => {
  // Nothing rolls `messages` back when runAgentTurn throws: the answered user turn, the tool call
  // and its observation are still there for whatever the browser sends next.
  await fresh([toolCallMessage("list_dir", { path: "." }, "x1"), chat(""), chat("fine now")]);
  await srv.get("/api/chat?message=look%20around");
  stub.reset();
  stub.setScript([chat("again")]);
  const res = await srv.get("/api/chat?message=again");
  assert.equal(res.json.reply, "again");
  const roles = stub.requests[0].body.messages.map((m) => m.role);
  assert.deepEqual(roles, ["system", "user", "assistant", "tool", "assistant", "user"]);
  assert.equal(stub.requests[0].body.messages[1].content, "look around");
});

test("history accumulates across requests until /api/reset wipes it", async () => {
  await fresh([chat("first"), chat("second")]);
  await srv.get("/api/chat?message=one");
  stub.reset();
  await srv.get("/api/chat?message=two");
  const msgs = stub.requests[0].body.messages;
  assert.deepEqual(msgs.map((m) => m.role), ["system", "user", "assistant", "user"]);
  assert.deepEqual(msgs.slice(1).map((m) => m.content), ["one", "first", "two"]);

  stub.reset();
  const res = await srv.post("/api/reset");
  assert.deepEqual(res.json, { ok: true });
  stub.setScript([chat("third")]);
  await srv.get("/api/chat?message=three");
  assert.deepEqual(stub.requests[0].body.messages.map((m) => m.role), ["system", "user"]);
});

test("PIN: the web surface never trims, so a long session ships the whole transcript every time", async () => {
  // Lesson 1.2 capped the context at 21 messages; neither cli.js nor server.js carries that rule.
  await fresh(() => chat("ack"));
  for (let i = 1; i <= 12; i++) await srv.get(`/api/chat?message=q${i}`);
  assert.equal(stub.requests[11].body.messages.length, 1 + 11 * 2 + 1);
  assert.equal(stub.requests[11].body.messages[1].content, "q1", "the very first question is still there");
});

test("a provider outage is a 500 with the provider's message, and the server stays up", async () => {
  await fresh([{ __status: 503, __body: "no capacity" }, chat("back again")]);
  const res = await srv.get("/api/chat?message=hi");
  assert.equal(res.status, 500);
  assert.deepEqual(res.json, { error: "HTTP 503: no capacity" });
  const after = await srv.get("/api/chat?message=hello%3F");
  assert.equal(after.status, 200);
  assert.equal(after.json.reply, "back again");
});

test("a model that answers with null content yields an empty reply the page renders as a blank bubble", async () => {
  await fresh([{ role: "assistant", content: null }]);
  const res = await srv.get("/api/chat?message=hi");
  assert.equal(res.status, 200);
  assert.deepEqual(res.json, { steps: [], reply: "" });
});

test("PIN: a prompt too long for the request line never reaches the agent", async () => {
  // /api/chat takes the message in the query string, so Node's 16 KB header cap bounds the prompt
  // before any of it is parsed. The page has no such guard and would show a bare fetch error.
  await fresh([chat("short")]);
  const big = "x".repeat(20000);
  let outcome;
  try {
    const res = await srv.get(`/api/chat?message=${encodeURIComponent(big)}`);
    outcome = { status: res.status, sent: stub.requests.length > 0 };
  } catch (err) {
    outcome = { error: err.cause?.code || err.message, sent: false };
  }
  assert.equal(outcome.sent, false, JSON.stringify(outcome));
  stub.reset();
  stub.setScript([chat("still alive")]);
  const ok = await srv.get("/api/chat?message=normal");
  assert.equal(ok.json.reply, "still alive", "the server survived it");
});
