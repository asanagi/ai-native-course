// tests/2_cli_compaction.test.js  (Layer 3 — lesson 2.1 delta: src/cli.js wiring)
// src/cli.js runs as a real child process inside a copy of the shipped tree, talking to
// the local stub. Only the 24 new lines are exercised: the banner, the richer /history,
// the manual /compact command and the auto-compaction hook after runAgentTurn.
import test from "node:test";
import assert from "node:assert/strict";
import { makeWorkspace, removeWorkspace } from "./helpers/workspace.js";
import { makeCliRunner, blockAfter } from "./helpers/cli.js";
import { startStubLLM, llmRouter, toolCallsMessage } from "./helpers/stub_llm.js";

const stub = await startStubLLM();
const runCli = makeCliRunner(stub);
const made = [];

test.after(async () => {
  await stub.close();
  for (const root of made) await removeWorkspace(root);
});

async function runSession(inputs, { chat = [], summary = [] } = {}) {
  const ws = await makeWorkspace();
  made.push(ws.root);
  const router = llmRouter({ chatReplies: chat, summaryReplies: summary });
  stub.setScript(router);
  const { code, lines, out, errOut } = await runCli(ws, inputs);
  stub.setScript(null);
  return { code, lines, out, errOut, router };
}

// Turn 2 of the lesson: one assistant message asking for two tools, which is what
// pushes the window from 3 to 8 messages in a single turn.
const TOOL_TURN = [
  toolCallsMessage([
    ["list_dir", { path: "src" }],
    ["read_file", { path: "package.json" }],
  ]),
  { role: "assistant", content: "Here are the scripts." },
];
const SUMMARY = [{ role: "assistant", content: "- PulseMetrics, port 4040, no Express" }];

test("the banner announces the new /compact command", async () => {
  const { lines, code } = await runSession(["/exit"]);
  assert.equal(code, 0);
  assert.equal(
    lines[0],
    "Compacting CLI Agent ready. Commands: /history, /compact, /clear, /exit"
  );
});

test("/history counts the window and previews the pinned system rule", async () => {
  const { lines } = await runSession(["/history", "/exit"]);
  const block = blockAfter(lines, "Messages in context (1):");
  assert.ok(block, `no /history output in ${JSON.stringify(lines.slice(0, 6))}`);
  // 64 characters then "...", which is why the lesson shows the rule cut mid-sentence.
  assert.deepEqual(block, [
    "Messages in context (1):",
    "  [0] system: You are a local Node.js engineering assistant. Use your tools to...",
  ]);
});

test("a quiet turn stays under the threshold and costs no summarization call", async () => {
  const { lines, router } = await runSession([
    "Remember: PulseMetrics on port 4040, never suggest Express.",
    "/history",
    "/exit",
  ], { chat: [{ role: "assistant", content: "Got it." }] });
  assert.ok(lines.includes("Agent > Got it."), `got: ${JSON.stringify(lines)}`);
  assert.ok(!lines.some((l) => l.includes("[Compaction]")), "a 3-message window must not compact");
  assert.equal(router.seen.summary.length, 0);
  assert.ok(!lines.some((l) => l.includes("[SUMMARY]")));
  const history = blockAfter(lines, "Messages in context (3):");
  assert.ok(history, `expected a 3-message window: ${JSON.stringify(lines)}`);
});

test("a two-call tool turn trips the threshold exactly as the lesson shows", async () => {
  const { lines, router } = await runSession(
    [
      "Remember: PulseMetrics on port 4040, never suggest Express.",
      "List the files in src and read package.json to check our scripts.",
      "/exit",
    ],
    { chat: [{ role: "assistant", content: "Got it." }, ...TOOL_TURN], summary: SUMMARY }
  );
  assert.ok(lines.includes("  [Tool] list_dir({\"path\":\"src\"})"), `got: ${JSON.stringify(lines)}`);
  assert.ok(lines.includes("  [Result] agent.js"));
  assert.ok(lines.includes('  [Tool] read_file({"path":"package.json"})'));
  assert.ok(lines.includes("  [Result] {"));
  assert.ok(lines.includes("  [Compaction] Compressed 8 messages into 7."));
  assert.equal(router.seen.summary.length, 1, "one compaction, one summarization call");
});

test("the checkpoint is a system message that /history badges with [SUMMARY]", async () => {
  const { lines, router } = await runSession(
    [
      "Remember: PulseMetrics on port 4040, never suggest Express.",
      "List the files in src and read package.json to check our scripts.",
      "/history",
      "/exit",
    ],
    { chat: [{ role: "assistant", content: "Got it." }, ...TOOL_TURN], summary: SUMMARY }
  );
  const history = blockAfter(lines, "Messages in context (7):");
  assert.ok(history, `expected a 7-message window: ${JSON.stringify(lines)}`);
  assert.equal(
    history[2],
    "  [1] system [SUMMARY]: [Conversation Summary]: - PulseMetrics, port 4040, no Express"
  );
  // The transcript line the model saw is the aged Turn 1, not the live tool chain.
  const transcript = router.seen.summary[0].messages[1].content;
  assert.ok(transcript.includes("never suggest Express."), `got: ${JSON.stringify(transcript)}`);
  assert.ok(!transcript.includes("output of list_dir"), "the tool chain stays in the window");
});

test("the aged turn's tool chain reaches the provider intact on the next call", async () => {
  const { router } = await runSession(
    [
      "Remember: PulseMetrics on port 4040, never suggest Express.",
      "List the files in src and read package.json to check our scripts.",
      "What port are we on?",
      "/exit",
    ],
    {
      chat: [{ role: "assistant", content: "Got it." }, ...TOOL_TURN, { role: "assistant", content: "4040." }],
      summary: SUMMARY,
    }
  );
  const last = router.seen.chat.at(-1);
  assert.ok(last, "the follow-up question must reach the provider");
  assert.equal(last.messages[0].role, "system");
  assert.match(last.messages[1].content, /^\[Conversation Summary\]:/);
  // Lesson 2.1's crash claim: no orphaned tool output and no tool_calls without its result.
  const ids = last.messages.flatMap((m) => (m.tool_calls || []).map((c) => c.id));
  const orphans = last.messages.filter(
    (m) => m.role === "tool" && !ids.includes(m.tool_call_id)
  );
  assert.deepEqual(orphans, [], `orphaned tool output would be an HTTP 400: ${JSON.stringify(last.messages.map((m) => m.role))}`);
  for (const id of ids) {
    assert.ok(last.messages.some((m) => m.role === "tool" && m.tool_call_id === id));
  }
});

test("PIN: /compact always logs, even when the gate refuses to split", async () => {
  const { lines, router } = await runSession(["/compact", "/exit"]);
  assert.ok(lines.includes("  [Compaction] Compressed 1 messages into 1."), `got: ${JSON.stringify(lines)}`);
  assert.equal(router.seen.summary.length, 0, "the manual branch still respects the threshold gate");
});

test("/compact folds a two-turn chat on demand", async () => {
  const { lines, router } = await runSession(
    [
      "first note",
      "second note",
      "/compact",
      "/history",
      "/exit",
    ],
    {
      chat: [
        { role: "assistant", content: "noted one" },
        { role: "assistant", content: "noted two" },
      ],
      summary: SUMMARY,
    }
  );
  assert.ok(lines.includes("  [Compaction] Compressed 5 messages into 4."), `got: ${JSON.stringify(lines)}`);
  assert.equal(router.seen.summary.length, 1);
  const history = blockAfter(lines, "Messages in context (4):");
  assert.equal(history.length, 5, `system + summary + 2 kept messages: ${JSON.stringify(history)}`);
});

test("compaction rolls forward: the window keeps exactly one checkpoint", async () => {
  const inputs = [
    "Remember: PulseMetrics on port 4040, never suggest Express.",
    "List the files in src and read package.json to check our scripts.",
    "What port are we on?",
    "And the library rule?",
    "/history",
    "/exit",
  ];
  const { lines } = await runSession(inputs, {
    chat: [
      { role: "assistant", content: "Got it." },
      ...TOOL_TURN,
      { role: "assistant", content: "4040." },
      { role: "assistant", content: "Never Express." },
    ],
    summary: SUMMARY,
  });
  assert.ok(lines.includes("  [Compaction] Compressed 9 messages into 4."), `got: ${JSON.stringify(lines)}`);
  // The second fold leaves 4 messages, and the last quiet turn stays under the threshold.
  const history = blockAfter(lines, "Messages in context (6):");
  assert.ok(history, `expected 6 messages after the last turn: ${JSON.stringify(lines)}`);
  const badges = history.filter((l) => l.includes("[SUMMARY]"));
  assert.equal(badges.length, 1, `rolling fold must not stack checkpoints: ${JSON.stringify(history)}`);
});

test("/clear drops the checkpoint along with the window", async () => {
  const { lines } = await runSession(
    [
      "Remember: PulseMetrics on port 4040, never suggest Express.",
      "List the files in src and read package.json to check our scripts.",
      "/clear",
      "/history",
      "/exit",
    ],
    { chat: [{ role: "assistant", content: "Got it." }, ...TOOL_TURN], summary: SUMMARY }
  );
  assert.ok(lines.includes("Cleared."));
  const history = blockAfter(lines, "Messages in context (1):");
  assert.equal(history.length, 2);
  assert.ok(!history.some((l) => l.includes("[SUMMARY]")));
});

test("PIN: blank input is skipped, and an unknown slash command goes to the model", async () => {
  const { lines, router } = await runSession(["", "/nope", "/exit"], {
    chat: [{ role: "assistant", content: "I do not know that command." }],
  });
  assert.ok(lines.includes("Agent > I do not know that command."), `got: ${JSON.stringify(lines)}`);
  assert.equal(router.seen.chat.length, 1, "the blank line must not cost a request");
  assert.equal(router.seen.chat[0].messages.at(-1).content, "/nope");
});

test("PIN: a summarization outage ends the session, since the hook is unguarded", async () => {
  const { code, errOut, lines } = await runSession(
    [
      "Remember: PulseMetrics on port 4040, never suggest Express.",
      "List the files in src and read package.json to check our scripts.",
      "/exit",
    ],
    {
      chat: [{ role: "assistant", content: "Got it." }, ...TOOL_TURN],
      summary: [{ __status: 500, __body: "provider down" }],
    }
  );
  // src/cli.js has no catch around the auto-compaction hook, so the outage reaches
  // main().catch and calls process.exit(1). On Windows that exit can race the stdout
  // flush, so only "not clean" is a stable claim here.
  assert.notEqual(code, 0, `the session must not end cleanly; out=${JSON.stringify(lines)}`);
  assert.match(errOut, /Error: HTTP 500: provider down/, `code=${code} err=${JSON.stringify(errOut)}`);
  assert.ok(!lines.some((l) => l.includes("Compressed")), "no compaction was reported");
});

test("every request goes to the injected stub endpoint, never the real provider", async () => {
  const { router } = await runSession(["hello", "/exit"], {
    chat: [{ role: "assistant", content: "hi" }],
  });
  assert.ok(router.seen.chat.length >= 1);
  assert.ok(stub.requests.every((r) => r.url === "/chat/completions"));
  assert.ok(stub.requests.every((r) => r.auth === "Bearer sk-test-123"));
  assert.ok(stub.requests.every((r) => r.body.model === "stub-chat"));
});
