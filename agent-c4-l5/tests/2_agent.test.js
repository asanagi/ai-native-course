// tests/2_agent.test.js — Layer 2: the real agent loop against a scripted LLM.
// Everything except the model is genuine code: tool dispatch, the Lesson 4.5
// image bridge, the approval gate, abort and maxSteps all run for real, so
// failures here are deterministic contract breaks, not LLM randomness.
import test, { after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";
import { makeWorkspace, removeWorkspace } from "./helpers/workspace.js";
import { startStubLLM, toolCallMessage } from "./helpers/stub_llm.js";

const ORIG_CWD = process.cwd();
const ws = await makeWorkspace();
process.chdir(ws.root);

// llm.js snapshots LLM_BASE_URL at module load, so env must point at the stub
// before the first import of the agent module graph (one stub for this file).
const stub = await startStubLLM();
process.env.LLM_BASE_URL = stub.baseUrl;
process.env.LLM_API_KEY = "test-key";
process.env.LLM_MODEL = "stub-model";
const { runAgentTurn } = await import("../src/agent.js");

after(async () => {
  process.chdir(ORIG_CWD);
  await stub.close();
  await removeWorkspace(ws.root);
});

const IMG = "assets/architecture-diagram.png";

test("inspect_image bridges into a tool confirmation + companion vision user message", async () => {
  stub.setScript([
    toolCallMessage("inspect_image", { path: IMG }, "call_inspect_1"),
    { role: "assistant", content: "The diagram shows Browser to Server over SSE." },
  ]);
  const messages = [
    { role: "system", content: "You are helpful." },
    { role: "user", content: `Inspect ${IMG} from disk and summarize it.` },
  ];
  const events = [];
  const reply = await runAgentTurn({ messages, onEvent: (e) => events.push(e) });
  assert.equal(reply, "The diagram shows Browser to Server over SSE.");

  // Exactly what the lesson screen shows: a short text tool turn ...
  const idx = messages.findIndex((m) => m.role === "tool" && m.tool_call_id === "call_inspect_1");
  assert.ok(idx > 0, "tool message exists for the call id");
  assert.equal(
    messages[idx].content,
    `Loaded image ${IMG} into the conversation for visual inspection.`
  );
  assert.ok(!messages[idx].content.includes("base64"), "no raw Base64 in the tool turn");

  // ... and the companion multimodal user message right after it.
  const companion = messages[idx + 1];
  assert.equal(companion.role, "user");
  assert.equal(companion.content[0].type, "text");
  assert.equal(companion.content[0].text, `Here is the ${IMG} requested via inspect_image:`);
  assert.match(companion.content[1].image_url.url, /^data:image\/png;base64,/);

  // The follow-up provider call must actually carry the image and the ids.
  const second = stub.requests[1];
  assert.equal(second.auth, "Bearer test-key");
  const carried = second.body.messages.some(
    (m) =>
      m.role === "user" &&
      Array.isArray(m.content) &&
      m.content.some((p) => p.type === "image_url" && p.image_url.url.startsWith("data:image/png;"))
  );
  assert.ok(carried, "second call includes an image_url part");
  assert.equal(second.body.messages.find((m) => m.role === "tool").tool_call_id, "call_inspect_1");
});

test("every call sends model, messages and advertised tools", async () => {
  const before = stub.requests.length;
  stub.setScript([{ role: "assistant", content: "ok" }]);
  await runAgentTurn({ messages: [{ role: "user", content: "ping" }] });
  const body = stub.requests[before].body;
  assert.equal(body.model, "stub-model");
  assert.equal(body.messages[0].role, "user");
  assert.ok(body.tools.some((t) => t.function.name === "inspect_image"));
});

test("several read-only calls in one assistant turn run in parallel", async () => {
  stub.setScript([
    {
      role: "assistant",
      content: null,
      tool_calls: [
        { id: "t1", type: "function", function: { name: "get_local_time", arguments: "{}" } },
        { id: "t2", type: "function", function: { name: "list_dir", arguments: '{"path":"docs"}' } },
      ],
    },
    { role: "assistant", content: "two reads" },
  ]);
  const events = [];
  await runAgentTurn({ messages: [{ role: "user", content: "both" }], onEvent: (e) => events.push(e) });
  const starts = events.filter((e) => e.type === "tool_start");
  assert.equal(starts.length, 2);
  assert.ok(starts.every((e) => e.parallel === true), "parallel flag on the read-only path");
  const ends = events.filter((e) => e.type === "tool_end");
  assert.ok(ends.some((e) => e.name === "list_dir" && e.output.includes("pricing.md")));
});

test("a gated tool pauses for approval; rejection is fed back and disk is untouched", async () => {
  stub.setScript([
    toolCallMessage("write_file", { path: "danger.txt", content: "boom" }, "call_w1"),
    { role: "assistant", content: "Understood — leaving the file alone." },
  ]);
  const approvals = [];
  const events = [];
  const messages = [{ role: "user", content: "write danger.txt" }];
  const reply = await runAgentTurn({
    messages,
    onEvent: (e) => events.push(e),
    onApproval: async (req) => {
      approvals.push(req);
      return { approved: false, feedback: "not now" };
    },
  });
  assert.equal(approvals.length, 1);
  assert.equal(approvals[0].name, "write_file");
  assert.match(approvals[0].preview, /\+\+\+ Write: danger\.txt/);
  assert.ok(events.some((e) => e.type === "approval_required"), "UI approval card event emitted");
  const toolMsg = messages.find((m) => m.tool_call_id === "call_w1");
  assert.equal(toolMsg.content, "[NOT EXECUTED] User rejected: not now");
  await assert.rejects(fs.access(path.join(ws.root, "danger.txt")), /ENOENT/);
  assert.equal(reply, "Understood — leaving the file alone.");
});

test("approving a gated tool lets it execute", async () => {
  stub.setScript([
    toolCallMessage("write_file", { path: "ok.txt", content: "hello" }, "call_w2"),
    { role: "assistant", content: "Wrote the file." },
  ]);
  const messages = [{ role: "user", content: "write ok.txt" }];
  await runAgentTurn({ messages, onApproval: async () => ({ approved: true }) });
  assert.equal(await fs.readFile(path.join(ws.root, "ok.txt"), "utf8"), "hello");
  assert.equal(
    messages.find((m) => m.tool_call_id === "call_w2").content,
    "Wrote 5 bytes to ok.txt"
  );
});

test("an aborted signal unwinds the loop as AbortError", async () => {
  const controller = new AbortController();
  controller.abort();
  await assert.rejects(
    runAgentTurn({ messages: [{ role: "user", content: "hi" }], signal: controller.signal }),
    (err) => err.name === "AbortError" && err.message === "Aborted by user"
  );
});

test("the loop fails loudly when maxSteps is exhausted", async () => {
  stub.setScript([
    toolCallMessage("get_local_time", {}),
    toolCallMessage("get_local_time", {}),
    toolCallMessage("get_local_time", {}),
  ]);
  await assert.rejects(
    runAgentTurn({ messages: [{ role: "user", content: "loop" }], maxSteps: 2 }),
    /Agent reached maxSteps \(2\) without a final answer\./
  );
});
