// tests/2_agent.test.js — Layer 2: the loop that lesson 3.1's tool plugs into.
// src/agent.js is byte-identical across all five class-3 samples, so this is the
// baseline the later lessons inherit: sequential execution, tool-result pairing,
// errors as text, and the step budget. It also pins what does NOT exist yet — no
// abort signal, no approval gate — so 3.2-3.5 know what must stay intact.
import test, { before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";
import { makeWorkspace, removeWorkspace } from "./helpers/workspace.js";
import { startStubLLM, toolCallMessage, toolCallsMessage } from "./helpers/stub_llm.js";

const FINAL = { role: "assistant", content: "Found it." };
const SEARCH = (query) => toolCallMessage("search_files", { query });

let ws;
let prevCwd;
let stub;
let runAgentTurn;

before(async () => {
  prevCwd = process.cwd();
  stub = await startStubLLM();
  ws = await makeWorkspace();
  // llm.js snapshots BASE_URL / API_KEY / MODEL and tools.js snapshots cwd at load.
  process.env.LLM_BASE_URL = stub.baseUrl;
  process.env.LLM_API_KEY = "test-key";
  process.env.LLM_MODEL = "stub-model";
  process.chdir(ws.root);
  ({ runAgentTurn } = await import("../src/agent.js"));
});

after(async () => {
  process.chdir(prevCwd);
  // Without this the stub's listening socket keeps the child process alive and
  // the runner waits on it forever.
  await stub.close();
  await removeWorkspace(ws.root);
});

const turn = (script) => {
  stub.setScript(script);
  const messages = [{ role: "system", content: "sys" }, { role: "user", content: "question" }];
  const events = [];
  return runAgentTurn({ messages, onEvent: (ev) => events.push(ev) }).then((reply) => ({
    messages,
    events,
    reply,
  }));
};

test("a plain answer needs no tools and closes with a done event", async () => {
  stub.setScript([FINAL]);
  const events = [];
  const reply = await runAgentTurn({
    messages: [{ role: "user", content: "hi" }],
    onEvent: (ev) => events.push(ev),
  });
  assert.equal(reply, "Found it.");
  assert.deepEqual(
    events.map((e) => e.type),
    ["step_start", "done"]
  );
  assert.equal(events.at(-1).step, 1);
});

test("the provider receives the catalog, model and bearer key", async () => {
  stub.setScript([FINAL]);
  await runAgentTurn({ messages: [{ role: "user", content: "hi" }] });
  const req = stub.requests.at(-1);
  assert.equal(req.url, "/chat/completions");
  assert.equal(req.auth, "Bearer test-key");
  assert.equal(req.body.model, "stub-model");
  assert.ok(req.body.tools.some((t) => t.function.name === "search_files"));
});

test("the catalog is omitted when no tools are passed", async () => {
  stub.setScript([FINAL]);
  await runAgentTurn({ messages: [{ role: "user", content: "hi" }], tools: [] });
  assert.equal("tools" in stub.requests.at(-1).body, false);
});

test("one search call pairs its output by tool_call_id, then answers", async () => {
  const { messages, events } = await turn([SEARCH("CLAUSE-REF-30"), FINAL]);
  const assistant = messages.find((m) => m.tool_calls?.length);
  const [toolMsg] = messages.filter((m) => m.role === "tool");
  assert.ok(assistant, "the scripted call never reached history");
  assert.equal(toolMsg.tool_call_id, assistant.tool_calls[0].id);
  assert.match(toolMsg.content, /docs\/billing-policy\.md:3: ## `CLAUSE-REF-30`/);
  assert.deepEqual(
    events.filter((e) => e.type.startsWith("tool_")).map((e) => e.type),
    ["tool_start", "tool_end"]
  );
  assert.equal(messages.at(-1).content, "Found it.");
});

test("multiple calls in one message run strictly sequentially", async () => {
  const { events } = await turn([
    toolCallsMessage([
      ["search_files", { query: "CLAUSE-REF-30" }],
      ["search_files", { query: "SKU-ENT-99" }],
    ]),
    FINAL,
  ]);
  assert.deepEqual(
    events.filter((e) => e.type.startsWith("tool_")).map((e) => e.type),
    ["tool_start", "tool_end", "tool_start", "tool_end"],
    "lesson 3.1 has no parallel branch, so a start must never follow another start"
  );
  assert.ok(
    events.every((e) => !("parallel" in e)),
    "PIN: the parallel flag only arrives in lesson 4.1"
  );
});

test("the model can chain searches and both results reach it", async () => {
  const base = stub.requests.length;
  const { messages } = await turn([SEARCH("CLAUSE-REF-30"), SEARCH("FRM-CANCEL-07"), FINAL]);
  assert.equal(stub.requests.length - base, 3, "one request per step");
  const toolMsgs = messages.filter((m) => m.role === "tool");
  assert.equal(toolMsgs.length, 2);
  assert.match(toolMsgs[0].content, /billing-policy\.md:3/);
  assert.match(toolMsgs[1].content, /billing-policy\.md/);
  // The third request must carry the whole transcript, not just the last turn.
  assert.deepEqual(
    stub.requests.at(-1).body.messages.map((m) => m.role),
    ["system", "user", "assistant", "tool", "assistant", "tool"]
  );
});

test("a broken tool call comes back as text, never a throw", async () => {
  const { messages, reply } = await turn([toolCallMessage("not_a_tool", {}, "call_bogus"), FINAL]);
  assert.equal(
    messages.find((m) => m.role === "tool").content,
    'Tool Error: Unknown tool "not_a_tool"'
  );
  assert.equal(reply, "Found it.");
});

test("malformed model arguments degrade to a Tool Error string", async () => {
  const { messages } = await turn([
    {
      role: "assistant",
      content: null,
      tool_calls: [
        { id: "call_bad", type: "function", function: { name: "search_files", arguments: "{oops" } },
      ],
    },
    FINAL,
  ]);
  assert.match(
    messages.find((m) => m.role === "tool").content,
    /^Tool Error \(search_files\): /
  );
});

test("an unfixable loop throws at the step budget and leaves history intact", async () => {
  stub.setScript(() => SEARCH("SKU-ENT-99"));
  const messages = [{ role: "user", content: "loop forever" }];
  await assert.rejects(
    () => runAgentTurn({ messages, maxSteps: 3 }),
    /Agent reached maxSteps \(3\) without a final answer\./
  );
  // 3 assistant turns plus 3 tool results on top of the seeded user message.
  assert.equal(messages.length, 7);
  assert.equal(messages.filter((m) => m.role === "tool").length, 3);
});

test("a provider outage surfaces as an error, not an empty turn", async () => {
  stub.setScript([{ __status: 503, __body: "provider down" }]);
  await assert.rejects(
    () => runAgentTurn({ messages: [{ role: "user", content: "hi" }] }),
    /HTTP 503: provider down/
  );
});

test("onEvent is optional, so the CLI can drive the same loop", async () => {
  stub.setScript([SEARCH("DEEP-NEST-77"), FINAL]);
  const reply = await runAgentTurn({ messages: [{ role: "user", content: "hi" }] });
  assert.equal(reply, "Found it.");
});

test("PIN: lesson 3.1 has no abort and no approval seam yet", async () => {
  // runAgentTurn accepts neither signal nor onApproval in this lesson, so a
  // mutating tool runs on trust even when a caller tries to gate or cancel it.
  // Lessons 4.2 and 4.3 add those parameters; this pins the starting point.
  stub.setScript([toolCallMessage("save_memory", { key: "ungated_key", value: "v" }), FINAL]);
  const controller = new AbortController();
  controller.abort();
  const reply = await runAgentTurn({
    messages: [{ role: "user", content: "remember this" }],
    signal: controller.signal,
    onApproval: () => ({ approved: false }),
  });
  assert.equal(reply, "Found it.", "the aborted signal was ignored");
  const raw = await fs.readFile(path.join(ws.root, ".agent", "memory.json"), "utf8");
  assert.ok(raw.includes("ungated_key"), "the denied tool still wrote to disk");
});
