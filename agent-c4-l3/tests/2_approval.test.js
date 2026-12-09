// tests/2_approval.test.js — Layer 2: lesson 4.3 human-in-the-loop gate.
// The gate lives in src/agent.js and src/cli.js. The CLI itself needs a real TTY,
// so these tests drive the same onApproval contract the CLI implements, against the
// real loop: pause before disk, report the preview, and keep going after a refusal.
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

const exists = (rel) =>
  fs.access(path.join(ws.root, rel)).then(
    () => true,
    () => false
  );

// Mirrors what src/cli.js does: read the preview, ask, answer with a decision.
function gate(decision) {
  const asked = [];
  return {
    asked,
    onApproval: async ({ name, args, preview }) => {
      // Check the file this very call targets, so tests stay independent of each
      // other's leftovers in the shared fixture.
      const target = JSON.parse(args || "{}").path;
      asked.push({ name, args, preview, target, existsNow: await exists(target) });
      return typeof decision === "function" ? decision({ name, args, preview }) : decision;
    },
  };
}

const types = (events) => events.map((e) => e.type);

test("an approved write pauses for review, then lands", async () => {
  stub.setScript([
    toolCallMessage("write_file", { path: "approved.txt", content: "new file" }, "call_aw_1"),
    { role: "assistant", content: "Created it." },
  ]);
  const g = gate({ approved: true });
  const events = [];
  const reply = await runAgentTurn({
    messages: [{ role: "user", content: "make the file" }],
    onApproval: g.onApproval,
    onEvent: (ev) => events.push(ev),
  });
  assert.equal(reply, "Created it.");
  assert.deepEqual(types(events), [
    "step_start",
    "tool_start",
    "approval_required",
    "tool_end",
    "step_start",
    "done",
  ]);
  // The whole point of the gate: review happens while nothing has been written.
  assert.equal(g.asked[0].target, "approved.txt");
  assert.equal(g.asked[0].existsNow, false, "the file must not exist while the user is asked");
  assert.equal(events[2].name, "write_file");
  assert.match(events[2].preview, /^\+\+\+ Write: approved\.txt \(1 lines\)/);
  assert.match(events[3].output, /^Wrote \d+ bytes to approved\.txt$/);
  assert.equal(await exists("approved.txt"), true, "approval must actually let the write through");
});

test("a rejection never touches the disk and teaches the model why", async () => {
  stub.setScript([
    toolCallMessage("write_file", { path: "rejected.txt", content: "should not exist" }, "call_rj_1"),
    { role: "assistant", content: "Understood, I will not write that." },
  ]);
  const g = gate({ approved: false, feedback: "not now" });
  const events = [];
  const messages = [{ role: "user", content: "make the file" }];
  const reply = await runAgentTurn({
    messages,
    onApproval: g.onApproval,
    onEvent: (ev) => events.push(ev),
  });
  assert.equal(await exists("rejected.txt"), false, "a rejected write must leave no trace");
  assert.equal(
    messages.find((m) => m.role === "tool").content,
    "[NOT EXECUTED] User rejected: not now"
  );
  assert.equal(events[3].output, "[NOT EXECUTED] User rejected: not now");
  // The loop continues rather than returning: the model gets a turn to adapt.
  assert.deepEqual(types(events).slice(-2), ["step_start", "done"]);
  assert.equal(reply, "Understood, I will not write that.");
});

test("a refusal without a reason still tells the model the tool was skipped", async () => {
  stub.setScript([
    toolCallMessage("write_file", { path: "noreason.txt", content: "x" }, "call_nr_1"),
    { role: "assistant", content: "ok" },
  ]);
  const events = [];
  await runAgentTurn({
    messages: [{ role: "user", content: "write" }],
    onApproval: async () => ({ approved: false }),
    onEvent: (ev) => events.push(ev),
  });
  assert.equal(events[3].output, "[NOT EXECUTED] User rejected: no reason given");
});

test("read-only tools are never gated, even in a parallel batch", async () => {
  stub.setScript([
    toolCallsMessage([
      ["search_files", { query: "uptime" }],
      ["read_file", { path: "AGENTS.md" }],
    ]),
    { role: "assistant", content: "no approval needed" },
  ]);
  const g = gate({ approved: false });
  const events = [];
  await runAgentTurn({
    messages: [{ role: "user", content: "look things up" }],
    onApproval: g.onApproval,
    onEvent: (ev) => events.push(ev),
  });
  assert.equal(g.asked.length, 0, "a read must not interrupt the user");
  assert.ok(!types(events).includes("approval_required"));
  assert.ok(events.filter((e) => e.type === "tool_start").every((e) => e.parallel === true));
  assert.ok(events.some((e) => e.type === "tool_end" && /Uptime target/.test(e.output || "")));
});

test("a patch is gated too, and its preview shows both sides of the edit", async () => {
  stub.setScript([
    toolCallMessage(
      "patch_file",
      { path: "config.json", oldText: '"language": "en"', newText: '"language": "fr"' },
      "call_pt_1"
    ),
    { role: "assistant", content: "Patched." },
  ]);
  const events = [];
  await runAgentTurn({
    messages: [{ role: "user", content: "switch to French" }],
    onApproval: async () => ({ approved: true }),
    onEvent: (ev) => events.push(ev),
  });
  assert.equal(events[2].name, "patch_file");
  assert.match(events[2].preview, /^--- Patch: config\.json/);
  assert.match(events[2].preview, /- "language": "en"/);
  assert.match(events[2].preview, /\+ "language": "fr"/);
  assert.match(await fs.readFile(ws.config, "utf8"), /"language": "fr"/);
});

test("in a mixed batch only the mutating call is gated, and nothing runs in parallel", async () => {
  stub.setScript([
    toolCallsMessage([
      ["read_file", { path: "AGENTS.md" }],
      ["write_file", { path: "mixed.txt", content: "mixed" }],
    ]),
    { role: "assistant", content: "done" },
  ]);
  const g = gate({ approved: true });
  const events = [];
  await runAgentTurn({
    messages: [{ role: "user", content: "read then write" }],
    onApproval: g.onApproval,
    onEvent: (ev) => events.push(ev),
  });
  assert.equal(g.asked.length, 1, "only the write needs a human");
  assert.equal(events.find((e) => e.type === "approval_required").name, "write_file");
  assert.ok(events.filter((e) => e.type === "tool_start").every((e) => e.parallel === false));
});

test("without an onApproval callback nothing can be gated", async () => {
  // Pinning why every entry point must pass one: the loop cannot gate on its own.
  stub.setScript([
    toolCallMessage("write_file", { path: "ungated.txt", content: "ungated" }, "call_ng_1"),
    { role: "assistant", content: "done" },
  ]);
  const events = [];
  await runAgentTurn({
    messages: [{ role: "user", content: "write without asking" }],
    onEvent: (ev) => events.push(ev),
  });
  assert.ok(!types(events).includes("approval_required"), "no callback, no card");
  assert.equal(await exists("ungated.txt"), true);
});
