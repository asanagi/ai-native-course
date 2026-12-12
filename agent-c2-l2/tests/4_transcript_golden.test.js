// tests/4_transcript_golden.test.js  (Layer 3 — lesson 2.2 on-screen golden)
// The lesson's claim is a two-process session: save facts in one `npm run cli`, exit,
// start a fresh process and find them still there. Both runs are real src/cli.js
// children sharing one workspace copy, replayed against the stub provider with the
// replies copied out of lesson_page.md.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";
import { makeWorkspace, removeWorkspace } from "./helpers/workspace.js";
import { makeCliRunner, blockAfter } from "./helpers/cli.js";
import { startStubLLM, llmRouter, toolCallsMessage } from "./helpers/stub_llm.js";

const stub = await startStubLLM();
const runCli = makeCliRunner(stub);
const ws = await makeWorkspace();

const TURN1 =
  "Remember these project facts across all sessions: PulseMetrics uses PostgreSQL 16, tests run with Vitest, and modules use named exports.";
// Key order is copied from the lesson: the model is free to serialize however it likes.
const SAVE_CALLS = toolCallsMessage([
  [
    "save_memory",
    { value: "PostgreSQL 16", key: "database_engine", category: "project" },
  ],
  ["save_memory", { key: "test_runner", value: "Vitest", category: "project" }],
  ["save_memory", { category: "project", key: "module_export_style", value: "named" }],
]);
const SAVE_REPLY = {
  role: "assistant",
  content:
    "I've saved these project facts: PulseMetrics uses PostgreSQL 16, tests run with Vitest, and modules use named exports.",
};
const TURN2 = "Which database, test runner, and export style does our project use?";
// The lesson shows an argument-less call, which is what makes the payload "{}".
const RECALL_CALL = {
  role: "assistant",
  content: null,
  tool_calls: [
    { id: "call_recall", type: "function", function: { name: "recall_memories", arguments: "{}" } },
  ],
};
const RECALL_REPLY = {
  role: "assistant",
  content:
    "Our project uses PostgreSQL 16 for the database, Vitest as the test runner, and the named export style.",
};

test.after(async () => {
  await stub.close();
  await removeWorkspace(ws.root);
});

// The two npm run cli processes from the lesson, in order.
const session1 = (async () => {
  const router = llmRouter({ chatReplies: [SAVE_CALLS, SAVE_REPLY], summaryReplies: [] });
  stub.setScript(router);
  const res = await runCli(ws, [TURN1, "/exit"]);
  stub.setScript(null);
  return { ...res, router };
})();

const session2 = (async () => {
  const { lines } = await session1;
  assert.ok(lines.includes("Agent > " + SAVE_REPLY.content), "session 1 must finish before session 2 starts");
  const router = llmRouter({
    chatReplies: [RECALL_CALL, RECALL_REPLY],
    summaryReplies: [],
  });
  stub.setScript(router);
  const res = await runCli(ws, [TURN2, "/memories", "/exit"]);
  stub.setScript(null);
  return { ...res, router };
})();

test("session 1 starts from an empty disk", async () => {
  const { lines } = await session1;
  assert.equal(
    lines[0],
    "Persistent CLI Agent ready. Stored memories: 0. Commands: /memories, /history, /compact, /clear, /exit"
  );
});

test("the model saves all three facts in one turn, printing each call verbatim", async () => {
  const { lines } = await session1;
  const calls = lines.filter((l) => l.startsWith("  [Tool] save_memory("));
  assert.deepEqual(calls, [
    '  [Tool] save_memory({"value":"PostgreSQL 16","key":"database_engine","category":"project"})',
    '  [Tool] save_memory({"key":"test_runner","value":"Vitest","category":"project"})',
    '  [Tool] save_memory({"category":"project","key":"module_export_style","value":"named"})',
  ]);
});

test("PIN: every result is capped at 80 characters with no ellipsis", async () => {
  const { lines } = await session1;
  const results = lines.filter((l) => l.startsWith("  [Result] "));
  assert.equal(results.length, 3, "the shipped renderer prints a result per call");
  for (const line of results) {
    const preview = line.slice("  [Result] ".length);
    assert.equal(preview.length, 80, `not an 80-char cut: ${JSON.stringify(line)}`);
    assert.ok(!preview.endsWith("..."), "the CLI truncates silently, unlike /history's preview");
  }
  assert.ok(
    results[0].startsWith('  [Result] {"status":"saved","entry":{"key":"database_engine","value":"PostgreSQL 16"')
  );
});

test("the acknowledgment prints and the window stays under the compaction gate", async () => {
  const { lines } = await session1;
  assert.ok(lines.includes("Agent > " + SAVE_REPLY.content), `got: ${JSON.stringify(lines)}`);
  assert.ok(
    !lines.some((l) => l.includes("[Compaction]")),
    "system + 6 messages sits exactly on lesson 2.1's threshold"
  );
});

test("session 1 leaves three readable facts on disk", async () => {
  const { code } = await session1;
  assert.equal(code, 0);
  const raw = await fs.readFile(path.join(ws.root, ".agent", "memory.json"), "utf8");
  assert.equal(raw, JSON.stringify(JSON.parse(raw), null, 2) + "\n");
  const items = JSON.parse(raw);
  assert.deepEqual(items.map((m) => m.key), ["database_engine", "test_runner", "module_export_style"]);
  assert.deepEqual(items.map((m) => m.value), ["PostgreSQL 16", "Vitest", "named"]);
  assert.deepEqual(items.map((m) => m.category), ["project", "project", "project"]);
});

test("session 2 is a fresh process that already knows the count", async () => {
  const { lines } = await session2;
  assert.equal(
    lines[0],
    "Persistent CLI Agent ready. Stored memories: 3. Commands: /memories, /history, /compact, /clear, /exit"
  );
  assert.deepEqual(blockAfter(lines, "Persistent memories (3):"), [
    "Persistent memories (3):",
    "  - [project] database_engine: PostgreSQL 16",
    "  - [project] test_runner: Vitest",
    "  - [project] module_export_style: named",
  ]);
});

test("the recall turn asks for everything and previews an array", async () => {
  const { lines } = await session2;
  assert.ok(lines.includes("  [Tool] recall_memories({})"), `got: ${JSON.stringify(lines)}`);
  assert.ok(lines.includes("  [Result] ["), "the pretty-printed list starts on its own line");
  assert.ok(lines.includes("Agent > " + RECALL_REPLY.content));
});

test("PIN: an empty recall payload still hands all three facts to the provider", async () => {
  const { router } = await session2;
  const asked = router.seen.chat.at(-1).messages;
  const toolMsg = asked.find((m) => m.role === "tool");
  assert.ok(toolMsg, `no tool message reached the provider: ${JSON.stringify(asked.map((m) => m.role))}`);
  assert.deepEqual(
    JSON.parse(toolMsg.content).map((m) => m.key),
    ["database_engine", "test_runner", "module_export_style"]
  );
});

test("the folded session-2 window never needed a summary", async () => {
  const { lines, code, errOut } = await session2;
  assert.equal(errOut, "");
  assert.equal(code, 0);
  assert.ok(!lines.some((l) => l.includes("[Compaction]")));
});
