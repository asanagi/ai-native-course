// tests/3_transcript_golden.test.js  (Layer 3 — lesson 2.1 on-screen golden)
// One real src/cli.js child replays lesson_page.md's session verbatim against the stub
// provider, then each assertion checks one line the lesson shows. The workspace is a
// copy of this sample, so `list_dir(src)` and `read_file(package.json)` print the same
// names and manifest the lesson did rather than a synthetic stand-in.
import test from "node:test";
import assert from "node:assert/strict";
import { makeWorkspace, removeWorkspace } from "./helpers/workspace.js";
import { makeCliRunner, blockAfter } from "./helpers/cli.js";
import { startStubLLM, llmRouter, toolCallsMessage } from "./helpers/stub_llm.js";

const stub = await startStubLLM();
const runCli = makeCliRunner(stub);
const ws = await makeWorkspace();

// Replies copied out of lesson_page.md, in the order the CLI consumes them.
const TURN1_REPLY = {
  role: "assistant",
  content:
    "Got it! I will keep in mind that we are building PulseMetrics on port 4040 and will not suggest Express.",
};
const TURN2_CALLS = toolCallsMessage([
  ["list_dir", { path: "src" }],
  ["read_file", { path: "package.json" }],
]);
const TURN2_REPLY = {
  role: "assistant",
  content: [
    "We have the following files in src: agent.js, cli.js, compaction.js, llm.js, server.js, structured_agent.js, tools.js, and validate.js.",
    "",
    "The package.json scripts are:",
    "* cli: `node --env-file=.env src/cli.js`",
    "* audit: `node --env-file=.env src/structured_agent.js`",
    "* web: `node --env-file=.env src/server.js`",
  ].join("\n"),
};
const TURN3_QUESTION =
  "What project are we building, what port does it use, and which library should you never suggest?";
const TURN3_REPLY = {
  role: "assistant",
  content:
    "We are building the PulseMetrics project, which uses port 4040. I should never suggest the Express library.",
};
// Shaped so the CLI's 64-character preview cut lands on the lesson's "[1] ...4040...".
const SUMMARY_REPLY = {
  role: "assistant",
  content: "**Project:** PulseMetrics\n**Port:** 4040\n**Rule:** never suggest Express",
};

const TURN1 =
  "Remember these constraints for today: we are building PulseMetrics, it runs on port 4040, and never suggest Express.";
const TURN2 = "List the files in src and read package.json to check our scripts.";

const session = (async () => {
  const router = llmRouter({
    chatReplies: [TURN1_REPLY, TURN2_CALLS, TURN2_REPLY, TURN3_REPLY],
    summaryReplies: [SUMMARY_REPLY],
  });
  stub.setScript(router);
  const res = await runCli(ws, [TURN1, TURN2, "/history", TURN3_QUESTION, "/exit"]);
  return { ...res, router };
})();

test.after(async () => {
  await session.catch(() => {});
  await stub.close();
  await removeWorkspace(ws.root);
});

test("the session starts with the compacting banner", async () => {
  const { lines } = await session;
  assert.equal(
    lines[0],
    "Compacting CLI Agent ready. Commands: /history, /compact, /clear, /exit"
  );
});

test("Turn 1 shares the project facts and is acknowledged verbatim", async () => {
  const { lines } = await session;
  assert.ok(
    lines.includes(`Agent > ${TURN1_REPLY.content}`),
    `got: ${JSON.stringify(lines.slice(0, 6))}`
  );
  // Turn 1 leaves 3 messages, so the first fold in the stream is Turn 2's.
  const fold = lines.findIndex((l) => l.includes("[Compaction]"));
  const tool = lines.findIndex((l) => l === '  [Tool] list_dir({"path":"src"})');
  assert.ok(fold > tool, `Turn 1 must not compact: fold=${fold}, tool=${tool}`);
});

test("Turn 2 runs both tools in one call and previews each result", async () => {
  const { lines } = await session;
  const start = lines.findIndex((l) => l === '  [Tool] list_dir({"path":"src"})');
  assert.ok(start > -1, `no list_dir line in ${JSON.stringify(lines)}`);
  assert.deepEqual(lines.slice(start, start + 4), [
    '  [Tool] list_dir({"path":"src"})',
    "  [Result] agent.js",
    '  [Tool] read_file({"path":"package.json"})',
    "  [Result] {",
  ]);
});

test("Turn 2 ends by folding 8 messages into 7", async () => {
  const { lines } = await session;
  assert.ok(
    lines.includes("Agent > We have the following files in src: agent.js, cli.js, compaction.js, llm.js, server.js, structured_agent.js, tools.js, and validate.js."),
    `reply not printed: ${JSON.stringify(lines)}`
  );
  assert.ok(lines.includes("* cli: `node --env-file=.env src/cli.js`"), "the multi-line reply stays verbatim");
  const compaction = lines.findIndex((l) => l.includes("[Compaction]"));
  assert.equal(lines[compaction], "  [Compaction] Compressed 8 messages into 7.");
});

test("/history renders the window exactly as the lesson printed it", async () => {
  const { lines } = await session;
  const history = blockAfter(lines, "Messages in context (7):");
  assert.ok(history, `no 7-message window: ${JSON.stringify(lines)}`);
  assert.deepEqual(history, [
    "Messages in context (7):",
    "  [0] system: You are a local Node.js engineering assistant. Use your tools to...",
    "  [1] system [SUMMARY]: [Conversation Summary]: **Project:** PulseMetrics **Port:** 4040...",
    "  [2] user: List the files in src and read package.json to check our scripts...",
    "  [3] assistant: [tool_calls: list_dir, read_file]",
    "  [4] tool: agent.js cli.js compaction.js llm.js server.js structured_agent....",
    '  [5] tool: { "name": "agent-c2-l1", "version": "0.1.0", "type": "module", "...',
    "  [6] assistant: We have the following files in src: agent.js, cli.js, compaction...",
  ]);
  // Every truncated preview is 64 characters plus the ellipsis, nothing else.
  for (const line of history.slice(1)) {
    const body = line.replace(/^  \[\d\] \w+( \[SUMMARY\])?: /, "");
    if (body.endsWith("...")) assert.equal(body.length, 67, `preview is not a 64-char cut: ${line}`);
  }
});

test("the aged turn is what the summarizer was asked to compress", async () => {
  const { router } = await session;
  assert.equal(router.seen.summary.length, 2, "Turn 2 and Turn 3 each fold the window once");
  const first = router.seen.summary[0].messages[1].content;
  assert.equal(
    first,
    `USER: ${TURN1}\nASSISTANT: ${TURN1_REPLY.content}`,
    `the whole of Turn 1 must reach the model: ${JSON.stringify(first)}`
  );
});

test("Turn 3 answers from the checkpoint and rolls it forward", async () => {
  const { lines, router } = await session;
  const asked = router.seen.chat.at(-1).messages;
  assert.equal(asked[0].role, "system");
  assert.match(asked[1].content, /^\[Conversation Summary\]:/);
  assert.equal(asked.at(-1).content, TURN3_QUESTION);
  assert.ok(lines.includes(`Agent > ${TURN3_REPLY.content}`), `got: ${JSON.stringify(lines)}`);
  assert.ok(lines.includes("  [Compaction] Compressed 9 messages into 4."));
});

test("PIN: nothing is printed after the last fold except the re-armed prompt", async () => {
  const { lines, code, errOut } = await session;
  assert.equal(errOut, "");
  assert.equal(code, 0, "the transcript ends with /exit, so the child must close cleanly");
  const fold = lines.findIndex((l) => l.includes("Compressed 9 messages"));
  assert.ok(fold > -1, "the lesson's final compaction line is missing");
  assert.deepEqual(lines.slice(fold + 1).filter((l) => l.trim() !== ""), []);
});
