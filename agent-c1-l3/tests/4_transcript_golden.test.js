// tests/4_transcript_golden.test.js  (Layer 4 — lesson 1.3 §4 replayed verbatim)
// The page's whole walkthrough is one question, three tools and one /history dump. Every string
// below is copied out of agent_class1/lesson1_3/lesson_page.md; the rows the shipped CLI cannot
// produce are pinned rather than patched.
import test, { before, after } from "node:test";
import assert from "node:assert/strict";
import { makeWorkspace, removeWorkspace, readShipped } from "./helpers/workspace.js";
import { startStubLLM, chat, toolCallsMessage } from "./helpers/stub_llm.js";
import { makeRunner } from "./helpers/run.js";

const QUESTION = "What files are in src, what does package.json say, and what is my local time?";
const ANSWER =
  "Your `src/` folder contains `agent.js`, `cli.js`, `llm.js`, and `tools.js`. `package.json` configures Node >=22.0.0 ESM with \"cli\", and your current local ISO time is `2026-11-17T19:50:12.418Z`.";

// The page's own /history preview rule, so its seven rows can be recomputed from real data.
const preview = (text) => {
  const body = (text || "").replace(/\s+/g, " ");
  return body.length > 56 ? body.slice(0, 56) + "..." : body;
};

const stub = await startStubLLM();
const runCli = makeRunner(stub, { waitForPrompt: true });
let ws;
let session;

before(async () => {
  // A bare copy of the sample, so the reader's own folder is what the tools see.
  ws = await makeWorkspace();
  stub.setScript([
    toolCallsMessage([
      ["list_dir", { path: "src" }],
      ["read_file", { path: "package.json" }],
      ["get_local_time", {}],
    ]),
    chat(ANSWER),
  ]);
  session = await runCli(ws, "src/cli.js", { inputs: [QUESTION, "/history", "/exit"] });
});
after(async () => {
  await removeWorkspace(ws.root);
  await stub.close();
});

test("the page's session runs to completion, exit 0 and a clean stderr", () => {
  assert.equal(session.code, 0);
  assert.equal(session.errOut, "");
});

test("the [Tool] lines are the page's, byte for byte", () => {
  const toolLines = session.lines.filter((l) => l.startsWith("  [Tool] "));
  assert.deepEqual(toolLines, [
    '  [Tool] list_dir({"path":"src"})',
    '  [Tool] read_file({"path":"package.json"})',
    "  [Tool] get_local_time({})",
  ]);
});

test("the [Result] lines are the page's, apart from the timestamp", () => {
  // The page lists one line per call, because the preview keeps only output.split("\\n")[0].
  const results = session.lines.filter((l) => l.startsWith("  [Result] "));
  assert.equal(results.length, 3);
  assert.equal(results[0], "  [Result] agent.js");
  assert.equal(results[1], "  [Result] {");
  assert.match(results[2], /^  \[Result\] \d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
});

test("PIN: the page's 2026-11-17T19:50:12.418Z is a recording, not a value you can reproduce", () => {
  // get_local_time returns new Date().toISOString(), so the third result is always "now". Fine in
  // a transcript, but nobody's rerun of §4 will ever show that line.
  const stamp = session.lines.find((l) => l.startsWith("  [Result] 2026-"));
  assert.notEqual(stamp, "  [Result] 2026-11-17T19:50:12.418Z");
  assert.ok(stamp.startsWith(`  [Result] ${new Date().toISOString().slice(0, 10)}`), stamp);
});

test("the final answer is printed exactly as the model wrote it", () => {
  assert.ok(session.lines.includes(`Agent > ${ANSWER}`), JSON.stringify(session.lines));
});

test("the grounded turn really did read the workspace", () => {
  // Two requests: the second one carries the three tool observations the answer is based on.
  assert.equal(stub.requests.length, 2);
  const second = stub.requests[1].body.messages;
  assert.deepEqual(second.map((m) => m.role), [
    "system", "user", "assistant", "tool", "tool", "tool",
  ]);
  assert.equal(second[3].content, "agent.js\ncli.js\nllm.js\ntools.js");
  assert.ok(second[4].content.includes('"scripts"'));
  assert.match(second[5].content, /Z$/, "the time observation is an ISO stamp");
});

test("the page's answer really is grounded in what the tools returned", () => {
  // The page's Agent line lists all four src files and the "cli" script, and the tool output above
  // really contains them, so the claim is honest about where the text came from.
  assert.deepEqual(
    stub.requests[1].body.messages[3].content.split("\n"),
    ["agent.js", "cli.js", "llm.js", "tools.js"]
  );
});

test("/history reports seven messages, which is the page's row count", () => {
  assert.ok(session.lines.includes("Messages in context: 7 (including system prompt)"), JSON.stringify(session.lines));
});

test("PIN: four of the page's seven /history rows cannot come from this sample", async () => {
  const pkg = JSON.parse(await readShipped("package.json"));
  const second = stub.requests[1].body.messages;
  const rows = second.map((m, i) => {
    const names = (m.tool_calls || []).map((c) => c.function.name).join(", ");
    const body = m.content || `[tool_calls: ${names}]`;
    return `  [${i}] ${m.role}: ${preview(body)}`;
  });
  rows.push(`  [6] assistant: ${preview(ANSWER)}`);

  const pageRows = [
    "  [0] system: Use your tools instead of guessing.",
    "  [1] user: What files are in src, what does package.json say, and w...",
    "  [2] assistant: [tool_calls: list_dir, read_file, get_local_time]",
    "  [3] tool: agent.js cli.js llm.js tools.js",
    "  [4] tool: { \"name\": \"local-agent\", \"type\": \"module\", \"engines\": ...",
    "  [5] tool: 2026-11-17T19:50:12.418Z",
    "  [6] assistant: Your `src/` folder contains `agent.js`, `cli.js`, `llm....",
  ];
  const differ = pageRows
    .map((row, i) => (row === rows[i] ? null : i))
    .filter((i) => i !== null);
  // [0] paraphrases the system prompt, [4] uses the old package name (this sample is
  // agent-c1-l3), [5] is a frozen timestamp, and [6] is cut two characters early.
  assert.deepEqual(differ, [0, 4, 5, 6]);
  assert.equal(pkg.name, "agent-c1-l3");
  assert.equal(rows[0], "  [0] system: You are a local Node.js engineering assistant. Use your ...");
  assert.equal(rows[4], "  [4] tool: { \"name\": \"agent-c1-l3\", \"version\": \"0.1.0\", \"type\": \"mo...");
});

test("PIN: the shipped /history has no rows to disagree with", async () => {
  const shipped = await readShipped("src/cli.js");
  assert.ok(shipped.includes("(including system prompt)"));
  assert.ok(!shipped.includes("forEach"), "no per-message listing exists in the sample");
});
