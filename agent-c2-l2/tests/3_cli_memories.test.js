// tests/3_cli_memories.test.js  (Layer 3 — lesson 2.2 delta: src/cli.js wiring)
// The real src/cli.js runs as a child process against the stub provider, so the
// .agent/memory.json it writes is written by the shipped code, not by a test double.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";
import { makeWorkspace, removeWorkspace, writeMemories } from "./helpers/workspace.js";
import { makeCliRunner, blockAfter } from "./helpers/cli.js";
import { startStubLLM, llmRouter, toolCallMessage } from "./helpers/stub_llm.js";

const stub = await startStubLLM();
const runCli = makeCliRunner(stub);
const made = [];

test.after(async () => {
  await stub.close();
  for (const root of made) await removeWorkspace(root);
});

async function runSession(inputs, { chat = [], summary = [], memories = null } = {}) {
  const ws = await makeWorkspace();
  made.push(ws.root);
  if (memories) await writeMemories(ws, memories);
  const router = llmRouter({ chatReplies: chat, summaryReplies: summary });
  stub.setScript(router);
  const { code, lines, out, errOut } = await runCli(ws, inputs);
  stub.setScript(null);
  return { code, lines, out, errOut, router, ws };
}

const FACT = {
  key: "database_engine",
  value: "PostgreSQL 16",
  category: "project",
  updatedAt: "2026-01-01T00:00:00.000Z",
};
const SECOND = {
  key: "test_runner",
  value: "Vitest",
  category: "project",
  updatedAt: "2026-01-02T00:00:00.000Z",
};
const SAVE_TURN = toolCallMessage("save_memory", {
  key: "module_export_style",
  value: "named",
  category: "project",
});

test("a first run announces an empty store and the new /memories command", async () => {
  const { lines, code } = await runSession(["/exit"]);
  assert.equal(code, 0);
  assert.equal(
    lines[0],
    "Persistent CLI Agent ready. Stored memories: 0. Commands: /memories, /history, /compact, /clear, /exit"
  );
});

test("the startup count is read from disk, not from the chat", async () => {
  const { lines } = await runSession(["/exit"], { memories: [FACT, SECOND] });
  assert.equal(
    lines[0],
    "Persistent CLI Agent ready. Stored memories: 2. Commands: /memories, /history, /compact, /clear, /exit"
  );
});

test("an empty store says so instead of printing a blank list", async () => {
  const { lines } = await runSession(["/memories", "/exit"]);
  assert.ok(
    lines.includes("No persistent memories saved in .agent/memory.json."),
    `got: ${JSON.stringify(lines.slice(0, 6))}`
  );
});

test("/memories renders each entry as [category] key: value", async () => {
  const { lines } = await runSession(["/memories", "/exit"], { memories: [FACT, SECOND] });
  assert.deepEqual(blockAfter(lines, "Persistent memories (2):"), [
    "Persistent memories (2):",
    "  - [project] database_engine: PostgreSQL 16",
    "  - [project] test_runner: Vitest",
  ]);
});

test("the system prompt now tells the model to save and recall on its own", async () => {
  const { router } = await runSession(["hello", "/exit"], {
    chat: [{ role: "assistant", content: "hi" }],
  });
  const prompt = router.seen.chat[0].messages[0].content;
  assert.match(prompt, /call save_memory immediately and confirm what was saved/);
  assert.match(prompt, /call recall_memories first and summarize the recalled facts clearly/);
});

test("a save turn writes the store from inside the child process", async () => {
  const { lines, ws } = await runSession(
    ["Modules use named exports, remember that.", "/memories", "/exit"],
    { chat: [SAVE_TURN, { role: "assistant", content: "Saved the export style." }] }
  );
  assert.ok(
    lines.includes('  [Tool] save_memory({"key":"module_export_style","value":"named","category":"project"})'),
    `got: ${JSON.stringify(lines)}`
  );
  assert.ok(lines.some((l) => l.startsWith('  [Result] {"status":"saved","entry":{"key":"module_export_style"')));
  assert.ok(lines.includes("  - [project] module_export_style: named"));
  const onDisk = JSON.parse(await fs.readFile(path.join(ws.root, ".agent", "memory.json"), "utf8"));
  assert.deepEqual(onDisk.map((m) => m.key), ["module_export_style"]);
});

test("a recall turn hands the disk facts to the provider as a tool result", async () => {
  const { lines, router } = await runSession(
    ["Which database does our project use?", "/exit"],
    {
      memories: [FACT, SECOND],
      chat: [
        toolCallMessage("recall_memories", { query: "database" }),
        { role: "assistant", content: "PostgreSQL 16." },
      ],
    }
  );
  assert.ok(lines.includes('  [Tool] recall_memories({"query":"database"})'), `got: ${JSON.stringify(lines)}`);
  const asked = router.seen.chat.at(-1).messages;
  const toolMsg = asked.find((m) => m.role === "tool");
  assert.ok(toolMsg, "the tool output must come back to the provider");
  const hits = JSON.parse(toolMsg.content);
  assert.deepEqual(hits.map((m) => m.key), ["database_engine"]);
  assert.equal(hits[0].value, "PostgreSQL 16");
});

test("PIN: /clear wipes the session layer but leaves disk memory listed", async () => {
  const { lines } = await runSession(
    ["Which database does our project use?", "/clear", "/memories", "/history", "/exit"],
    {
      memories: [FACT],
      chat: [
        toolCallMessage("recall_memories", { query: "database" }),
        { role: "assistant", content: "PostgreSQL 16." },
      ],
    }
  );
  assert.ok(lines.includes("Cleared."));
  assert.ok(lines.includes("  - [project] database_engine: PostgreSQL 16"), "disk memory survives /clear");
  assert.ok(lines.includes("Messages in context (1):"), "the chat window is back to just the prompt");
});

test("a second process starts with the memories the first one saved", async () => {
  const ws = await makeWorkspace();
  made.push(ws.root);
  const router = llmRouter({
    chatReplies: [SAVE_TURN, { role: "assistant", content: "Saved." }],
    summaryReplies: [],
  });
  stub.setScript(router);
  const first = await runCli(ws, ["Remember: modules use named exports.", "/exit"]);
  const second = await runCli(ws, ["/memories", "/exit"]);
  stub.setScript(null);
  assert.ok(first.lines.some((l) => l.startsWith("  [Tool] save_memory(")));
  assert.equal(
    second.lines[0],
    "Persistent CLI Agent ready. Stored memories: 1. Commands: /memories, /history, /compact, /clear, /exit"
  );
  assert.ok(second.lines.includes("  - [project] module_export_style: named"));
});

test("nothing reaches a real provider", async () => {
  const { router } = await runSession(["hello", "/exit"], {
    chat: [{ role: "assistant", content: "hi" }],
  });
  assert.ok(router.seen.chat.length >= 1);
  assert.ok(stub.requests.every((r) => r.url === "/chat/completions"));
  assert.ok(stub.requests.every((r) => r.auth === "Bearer sk-test-123"));
});
