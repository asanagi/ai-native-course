// tests/2_context_cli.test.js  (Layer 3 — lesson 2.3 delta: src/cli.js wiring)
// The real src/cli.js runs as a child process against the stub provider, so the prompt
// the lesson claims is assembled from disk is captured exactly as the provider receives
// it. Nothing here re-implements context.js: assertions compare CLI output with what the
// model was actually sent.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";
import { makeWorkspace, removeWorkspace, writeMemories } from "./helpers/workspace.js";
import { makeCliRunner } from "./helpers/cli.js";
import { startStubLLM, llmRouter, isSummaryRequest, toolCallMessage } from "./helpers/stub_llm.js";

const stub = await startStubLLM();
const runCli = makeCliRunner(stub);
const made = [];

test.after(async () => {
  await stub.close();
  for (const root of made) await removeWorkspace(root);
});

async function runSession(inputs, { chat = [], summary = [], memories = null, agentsMd } = {}) {
  const ws = await makeWorkspace(agentsMd === null ? { agentsMd: null } : agentsMd ? { agentsMd } : {});
  made.push(ws.root);
  if (memories) await writeMemories(ws, memories);
  const router = llmRouter({ chatReplies: chat, summaryReplies: summary });
  stub.setScript(router);
  const { code, lines, out, errOut } = await runCli(ws, inputs);
  stub.setScript(null);
  return { code, lines, out, errOut, router, ws };
}

const HELLO = [{ role: "assistant", content: "hi" }];
const MEMORY = {
  key: "staging_health_port",
  value: "8443",
  category: "project",
  updatedAt: "2026-01-01T00:00:00.000Z",
};

test("the banner reports the discovered guide and the memory count", async () => {
  const { lines, code } = await runSession(["/exit"]);
  assert.equal(code, 0);
  assert.equal(lines[0], "Dynamic Context Agent ready. Rules: AGENTS.md | Memories: 0.");
  assert.equal(
    lines[1],
    "Commands: /context, /memories, /history, /compact, /clear, /exit"
  );
});

test("a folder without AGENTS.md says none instead of failing to start", async () => {
  const { lines } = await runSession(["/exit"], { agentsMd: null });
  assert.equal(lines[0], "Dynamic Context Agent ready. Rules: none | Memories: 0.");
});

test("the count on the banner comes from the disk store", async () => {
  const { lines } = await runSession(["/exit"], { memories: [MEMORY, { ...MEMORY, key: "lint" }] });
  assert.equal(lines[0], "Dynamic Context Agent ready. Rules: AGENTS.md | Memories: 2.");
});

test("the first request carries the assembled three-section prompt", async () => {
  const { router } = await runSession(["hello", "/exit"], { chat: HELLO, memories: [MEMORY] });
  const prompt = router.seen.chat[0].messages[0].content;
  assert.ok(prompt.includes("## Runtime Environment"), prompt.slice(0, 200));
  assert.ok(prompt.includes("## Workspace Rules (AGENTS.md)"));
  assert.ok(prompt.includes("## Saved Project Memories (.agent/memory.json)"));
  assert.ok(prompt.includes("Never suggest Express"), "the guide is inlined, not fetched");
  assert.ok(prompt.includes("- [project] staging_health_port: 8443"), "so are the saved facts");
});

test("/context prints the same prompt and its exact character count", async () => {
  const { out, router } = await runSession(["/context", "hello", "/exit"], { chat: HELLO });
  const prompt = router.seen.chat[0].messages[0].content;
  assert.ok(
    out.includes(`System context (${prompt.length} chars):\n${prompt.slice(0, 48)}`),
    `printed header does not match the ${prompt.length}-char prompt the model received`
  );
  assert.ok(out.includes(prompt.slice(-48)), "the tail of the prompt is printed too");
});

test("the agent answers rules and facts directly, with zero tool calls", async () => {
  const { lines, router } = await runSession(
    ["Which web framework is forbidden here, and what port does our staging health endpoint use?", "/exit"],
    {
      memories: [MEMORY],
      chat: [
        {
          role: "assistant",
          content: "Express is forbidden, and the staging health endpoint runs on port 8443.",
        },
      ],
    }
  );
  assert.equal(router.seen.chat.length, 1, "one turn, one request: no recall round-trip");
  assert.ok(!lines.some((l) => l.startsWith("  [Tool]")), `got: ${JSON.stringify(lines)}`);
  assert.ok(lines.includes("Agent > Express is forbidden, and the staging health endpoint runs on port 8443."));
});

test("a fact saved mid-session is in the prompt of the very next turn", async () => {
  const save = toolCallMessage("save_memory", { key: "staging_health_port", value: "8443", category: "project" });
  const { router } = await runSession(
    ["Remember across sessions: PulseMetrics staging health endpoint runs on port 8443.", "what port?", "/exit"],
    { chat: [save, { role: "assistant", content: "Saved it." }, { role: "assistant", content: "8443." }] }
  );
  assert.ok(!router.seen.chat[0].messages[0].content.includes("staging_health_port"));
  assert.ok(
    router.seen.chat.at(-1).messages[0].content.includes("- [project] staging_health_port: 8443"),
    "messages[0] is rebuilt after the turn, so no restart is needed"
  );
});

test("a mid-session edit to AGENTS.md is picked up without a restart", async () => {
  const ws = await makeWorkspace();
  made.push(ws.root);
  stub.reset();
  let chats = 0;
  stub.setScript(async (body) => {
    if (isSummaryRequest(body)) return { role: "assistant", content: "- summary" };
    chats++;
    if (chats === 1) {
      // Rewritten while the child is mid-turn: the refresh runs after the reply.
      await fs.writeFile(path.join(ws.root, "AGENTS.md"), "# Edited Rules\n- Only edit DIST files.\n", "utf8");
      return { role: "assistant", content: "noted" };
    }
    return { role: "assistant", content: "second" };
  });
  const { out } = await runCli(ws, ["first", "/context", "again", "/exit"]);
  const prompts = stub.requests
    .filter((r) => !isSummaryRequest(r.body))
    .map((r) => r.body.messages[0].content);
  assert.ok(!prompts[0].includes("Only edit DIST files"), "Turn 1 started with the old guide");
  assert.ok(out.includes("Only edit DIST files"), "messages[0] was rebuilt after the turn");
  assert.ok(prompts[1].includes("Only edit DIST files"), "and the next turn sends the new one");
  stub.setScript(null);
});

test("PIN: /clear reloads the context and announces it differently than lesson 2.2", async () => {
  const { lines } = await runSession(["hello", "/clear", "/exit"], { chat: HELLO });
  assert.ok(lines.includes("Cleared (context reloaded)."), `got: ${JSON.stringify(lines)}`);
});

test("the dynamic prompt survives compaction at index 0", async () => {
  const twoCalls = {
    role: "assistant",
    content: null,
    tool_calls: [
      { id: "c1", type: "function", function: { name: "list_dir", arguments: '{"path":"src"}' } },
      { id: "c2", type: "function", function: { name: "read_file", arguments: '{"path":"package.json"}' } },
    ],
  };
  const { router } = await runSession(
    ["facts first", "list and read", "and now?", "/exit"],
    {
      memories: [MEMORY],
      chat: [
        { role: "assistant", content: "noted" },
        twoCalls,
        { role: "assistant", content: "done" },
        { role: "assistant", content: "still here" },
      ],
      summary: [{ role: "assistant", content: "- folded" }],
    }
  );
  const last = router.seen.chat.at(-1).messages;
  assert.match(last[0].content, /## Workspace Rules \(AGENTS\.md\)/);
  assert.match(last[1].content, /^\[Conversation Summary\]:/);
  assert.ok(router.seen.summary.length >= 1, "the fixture must actually trip compaction");
});
