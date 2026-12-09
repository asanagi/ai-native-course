// tests/2_agent.test.js — Layer 2: the lesson 4.1 agent loop.
// The real src/agent.js runs end to end against a scripted stub provider, so
// parallel dispatch, tool-result pairing and the step budget are asserted without
// a network call or a single coin flip.
import test, { before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";
import { makeWorkspace, removeWorkspace } from "./helpers/workspace.js";
import { startStubLLM, toolCallMessage, toolCallsMessage } from "./helpers/stub_llm.js";

let ws;
let stub;
let runAgentTurn;
let prevCwd;

before(async () => {
  prevCwd = process.cwd();
  ws = await makeWorkspace();
  stub = await startStubLLM();
  // llm.js reads these at module load, so they must exist before the import.
  process.env.LLM_BASE_URL = stub.baseUrl;
  process.env.LLM_API_KEY = "test-key";
  process.env.LLM_MODEL = "stub-model";
  process.chdir(ws.root);
  ({ runAgentTurn } = await import("../src/agent.js"));
});

after(async () => {
  process.chdir(prevCwd);
  await stub.close();
  await removeWorkspace(ws.root);
});

// Collects onEvent traffic so tests can assert ordering, not just the return value.
function tracker() {
  const events = [];
  return { events, onEvent: (ev) => events.push(ev) };
}

const types = (events) => events.map((e) => e.type);

test("a plain answer needs no tools and closes with a done event", async () => {
  stub.setScript([{ role: "assistant", content: "No tools needed." }]);
  const t = tracker();
  const messages = [{ role: "user", content: "hello" }];
  const reply = await runAgentTurn({ messages, onEvent: t.onEvent });
  assert.equal(reply, "No tools needed.");
  assert.deepEqual(types(t.events), ["step_start", "done"]);
  assert.equal(t.events[0].step, 1);
  assert.equal(t.events.at(-1).content, "No tools needed.");
});

test("the provider is called with the tool catalog and bearer auth", async () => {
  stub.setScript([{ role: "assistant", content: "ok" }]);
  await runAgentTurn({ messages: [{ role: "user", content: "hi" }] });
  const req = stub.requests.at(-1);
  assert.equal(req.url, "/chat/completions");
  assert.equal(req.auth, "Bearer test-key");
  assert.equal(req.body.model, "stub-model");
  const names = req.body.tools.map((d) => d.function.name);
  assert.ok(names.includes("write_file") && names.includes("patch_file"), "write tools must be advertised");
});

test("one tool call runs, pairs its output by tool_call_id, then answers", async () => {
  stub.setScript([
    toolCallMessage("get_local_time", {}, "call_time_1"),
    { role: "assistant", content: "The time is recorded." },
  ]);
  const t = tracker();
  const messages = [{ role: "user", content: "what time is it" }];
  const reply = await runAgentTurn({ messages, onEvent: t.onEvent });
  assert.equal(reply, "The time is recorded.");
  assert.deepEqual(types(t.events), [
    "step_start",
    "tool_start",
    "tool_end",
    "step_start",
    "done",
  ]);
  assert.equal(t.events[1].parallel, false, "a lone call is not a parallel batch");
  const toolMsg = messages.find((m) => m.role === "tool");
  assert.equal(toolMsg.tool_call_id, "call_time_1");
  assert.match(toolMsg.content, /^\d{4}-\d{2}-\d{2}T/);
});

test("multiple read-only calls run in parallel and are flagged as such", async () => {
  const batch = toolCallsMessage([
    ["search_files", { query: "uptime" }],
    ["read_file", { path: "AGENTS.md" }],
    ["list_dir", { path: "docs" }],
  ]);
  stub.setScript([batch, { role: "assistant", content: "Both lookups agree." }]);
  const t = tracker();
  const messages = [{ role: "user", content: "check the docs" }];
  await runAgentTurn({ messages, onEvent: t.onEvent });
  const starts = t.events.filter((e) => e.type === "tool_start");
  const ends = t.events.filter((e) => e.type === "tool_end");
  assert.equal(starts.length, 3);
  assert.ok(starts.every((e) => e.parallel === true), "read-only batches must be marked parallel");
  assert.ok(ends.every((e) => e.parallel === true));
  // Every start lands before any result, which is what parallel dispatch means.
  assert.deepEqual(types(t.events).slice(1, 7), [
    "tool_start",
    "tool_start",
    "tool_start",
    "tool_end",
    "tool_end",
    "tool_end",
  ]);
  // Three concurrent completions must still be written back in call order, or
  // the provider sees results attached to the wrong tool_call_id.
  const toolMsgs = messages.filter((m) => m.role === "tool");
  assert.deepEqual(toolMsgs.map((m) => m.tool_call_id), batch.tool_calls.map((c) => c.id));
  assert.match(toolMsgs[0].content, /docs\/sla\.md:2: Uptime target is 99\.9 percent\./);
  assert.match(toolMsgs[1].content, /# Test Workspace/);
  assert.match(toolMsgs[2].content, /pricing\.md/);
});

test("a write mixed into reads forces the sequential path", async () => {
  stub.setScript([
    toolCallsMessage([
      ["read_file", { path: "AGENTS.md" }],
      ["write_file", { path: "out/summary.txt", content: "written sequentially" }],
    ]),
    { role: "assistant", content: "Saved." },
  ]);
  const t = tracker();
  await runAgentTurn({ messages: [{ role: "user", content: "summarize and save" }], onEvent: t.onEvent });
  const starts = t.events.filter((e) => e.type === "tool_start");
  assert.equal(starts.length, 2);
  assert.ok(starts.every((e) => e.parallel === false), "a mutating call in the batch must not run in parallel");
  assert.equal(
    await fs.readFile(path.join(ws.root, "out", "summary.txt"), "utf8"),
    "written sequentially"
  );
});

test("lesson 4.1 has no approval gate yet: a gated tool executes on trust", async () => {
  // Pinning the pre-4.3 contract. The gate is introduced later in the class, so
  // this sample must not quietly gain it.
  stub.setScript([
    toolCallMessage("write_file", { path: "ungated.md", content: "# Written without asking" }),
    { role: "assistant", content: "Done." },
  ]);
  const t = tracker();
  await runAgentTurn({ messages: [{ role: "user", content: "write it" }], onEvent: t.onEvent });
  assert.ok(!types(t.events).includes("approval_required"), "no approval event exists in lesson 4.1");
  assert.match(await fs.readFile(path.join(ws.root, "ungated.md"), "utf8"), /Written without asking/);
});

test("tool failures come back as model-visible text instead of throwing", async () => {
  stub.setScript([
    toolCallMessage("read_file", { path: "../outside.txt" }, "call_bad_1"),
    { role: "assistant", content: "I could not read that." },
  ]);
  const messages = [{ role: "user", content: "read outside please" }];
  const reply = await runAgentTurn({ messages });
  assert.equal(reply, "I could not read that.");
  const toolMsg = messages.find((m) => m.role === "tool");
  assert.match(toolMsg.content, /^Tool Error \(read_file\): Access denied/);
});

test("the step budget is enforced by throwing, and the system stays intact", async () => {
  // Always answer with another tool call so no final reply ever arrives.
  stub.setScript((body) => toolCallMessage("get_local_time", {}, `call_loop_${body.messages.length}`));
  const messages = [{ role: "user", content: "loop forever" }];
  await assert.rejects(
    () => runAgentTurn({ messages, maxSteps: 3 }),
    /Agent reached maxSteps \(3\) without a final answer\./
  );
  // Three steps means one assistant turn plus one tool result per step.
  assert.equal(messages.filter((m) => m.role === "assistant").length, 3);
  assert.equal(messages.filter((m) => m.role === "tool").length, 3);
});

test("onEvent is optional, so the CLI can drive the same loop", async () => {
  stub.setScript([{ role: "assistant", content: "silent run" }]);
  assert.equal(await runAgentTurn({ messages: [{ role: "user", content: "hi" }] }), "silent run");
});
