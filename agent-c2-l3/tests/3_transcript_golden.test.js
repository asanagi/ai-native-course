// tests/3_transcript_golden.test.js  (Layer 3 + 4 — lesson 2.3 "Verify in Terminal")
// Replays lesson_page.md's walkthrough across TWO processes in one folder, which is the
// whole point of the lesson: the prompt is assembled from disk at startup, so a fact
// saved in run 1 is already inside messages[0] in run 2 with no tool call. Everything is
// asserted against the real src/cli.js stdout and the requests the stub provider caught.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";
import { makeWorkspace, removeWorkspace, memoryFile, PKG_ROOT } from "./helpers/workspace.js";
import { makeCliRunner } from "./helpers/cli.js";
import { startStubLLM, llmRouter, toolCallMessage } from "./helpers/stub_llm.js";

// lesson2_3/lesson_page.md §1, quoted verbatim.
const LESSON_RULES = `# PulseMetrics Engineering Rules

- **Stack**: TypeScript strict mode, Zod validation, Vitest tests.
- **Data**: PostgreSQL 16 only; always use parameterized SQL queries.
- **Forbidden**: Never suggest Express, raw \`any\`, or hardcoded secrets.
- **Style**: Keep technical answers under 5 concise bullet points.
- **Memory**: Workspace rules and \`.agent/memory.json\` guide all replies.
`;

const FACT_PROMPT =
  "Remember across sessions: PulseMetrics staging health endpoint runs on port 8443.";
const QUESTION =
  "Which web framework is forbidden here, and what port does our staging health endpoint use?";
const ANSWER =
  "Express is forbidden, and the staging health endpoint runs on port 8443.";

const stub = await startStubLLM();
const runCli = makeCliRunner(stub);
const ws = await makeWorkspace();
const made = [ws.root];

test.after(async () => {
  await stub.close();
  for (const root of made) await removeWorkspace(root);
});

// Each "/context" print runs from its header to the next re-armed "You > " prompt.
const contextBlocks = (out) =>
  out.split("System context (").slice(1).map((chunk) => chunk.split("You > ")[0].trimEnd());

const lineStarting = (lines, prefix) => lines.find((l) => l.startsWith(prefix));

test("the sample's AGENTS.md is the guide the lesson page prints", async () => {
  const shipped = await fs.readFile(path.join(PKG_ROOT, "AGENTS.md"), "utf8");
  assert.equal(shipped, LESSON_RULES);
});

const SAVE_CALL = toolCallMessage("save_memory", {
  key: "staging_health_port",
  value: "8443",
  category: "project",
});

let firstRun;
let firstRouter;

test("run 1 starts with an empty store and says so", async () => {
  firstRouter = llmRouter({
    chatReplies: [SAVE_CALL, { role: "assistant", content: "Saved it as staging_health_port." }],
    summaryReplies: [],
  });
  stub.setScript(firstRouter);
  firstRun = await runCli(ws, ["/context", FACT_PROMPT, "/context", "/exit"]);
  stub.setScript(null);
  assert.equal(firstRun.code, 0);
  assert.equal(firstRun.lines[0], "Dynamic Context Agent ready. Rules: AGENTS.md | Memories: 0.");
  assert.match(firstRun.lines[1], /^Commands: \/context, /);
  const before = contextBlocks(firstRun.out)[0];
  assert.match(before, /^(\d+) chars\):\nYou are a local Node\.js engineering assistant\./);
  assert.ok(before.includes("## Workspace Rules (AGENTS.md)\n# PulseMetrics Engineering Rules"));
  assert.ok(before.includes("## Saved Project Memories (.agent/memory.json)\n(No saved memories yet)"));
});

test("the durable fact goes through save_memory and lands on disk", () => {
  assert.equal(
    lineStarting(firstRun.lines, "  [Tool] save_memory("),
    '  [Tool] save_memory({"key":"staging_health_port","value":"8443","category":"project"})'
  );
  // The receipt the tool handed back is echoed to the model in the next request, so the
  // golden can check the real JSON instead of a hand-copied string.
  const toolMsg = firstRouter.seen.chat[1].messages.find((m) => m.role === "tool");
  const receipt = JSON.parse(toolMsg.content);
  assert.equal(receipt.status, "saved");
  assert.equal(receipt.total, 1);
  assert.deepEqual(
    { key: receipt.entry.key, value: receipt.entry.value, category: receipt.entry.category },
    { key: "staging_health_port", value: "8443", category: "project" }
  );
  assert.match(receipt.entry.updatedAt, /^\d{4}-\d{2}-\d{2}T/);
  assert.ok(firstRun.lines.includes("Agent > Saved it as staging_health_port."));
});

test("PIN: the [Result] preview is a silent 80-character cut, so the receipt is never shown whole", () => {
  const toolMsg = firstRouter.seen.chat[1].messages.find((m) => m.role === "tool");
  assert.equal(
    lineStarting(firstRun.lines, "  [Result] "),
    `  [Result] ${toolMsg.content.split("\n")[0].slice(0, 80)}`
  );
  assert.ok(!lineStarting(firstRun.lines, "  [Result] ").endsWith("..."), "no ellipsis is added");
});

test("/context in the same session already shows the new fact after the turn", async () => {
  const saved = await fs.readFile(memoryFile(ws), "utf8");
  assert.match(saved, /"key": "staging_health_port",\s*\n\s*"value": "8443",\s*\n\s*"category": "project"/);
  const after = contextBlocks(firstRun.out)[1];
  assert.ok(after.includes("- [project] staging_health_port: 8443"), after.slice(-200));
});

let secondRun;

test("run 2 restarts and reports the stored fact in the banner", async () => {
  stub.reset(); // from here on, stub.requests holds only the restarted session
  stub.setScript(llmRouter({ chatReplies: [{ role: "assistant", content: ANSWER }], summaryReplies: [] }));
  secondRun = await runCli(ws, ["/context", QUESTION, "/exit"]);
  stub.setScript(null);
  assert.equal(secondRun.code, 0);
  assert.equal(secondRun.lines[0], "Dynamic Context Agent ready. Rules: AGENTS.md | Memories: 1.");
  assert.ok(contextBlocks(secondRun.out)[0].includes("- [project] staging_health_port: 8443"));
});

test("the restart answers rules and facts with zero tool calls", () => {
  assert.ok(!secondRun.out.includes("  [Tool]"), "no recall_memories round-trip after a restart");
  assert.ok(secondRun.lines.includes(`Agent > ${ANSWER}`), JSON.stringify(secondRun.lines));
  const chats = stub.requests.filter((r) => r.body.messages.some((m) => m.role === "user"));
  assert.equal(chats.length, 1, "one question, one request");
  const sent = chats[0].body.messages;
  assert.equal(sent.length, 2, "messages[0] plus the question — no tool transcript");
  assert.ok(sent[0].content.includes("- [project] staging_health_port: 8443"));
  assert.ok(sent[0].content.includes("- **Forbidden**: Never suggest Express"));
  assert.equal(sent[1].role, "user");
  assert.equal(sent[1].content, QUESTION);
});

test("the character count /context prints is the prompt the model receives", () => {
  const printed = Number(contextBlocks(secondRun.out)[0].match(/^(\d+) chars\)/)[1]);
  const sent = stub.requests.at(-1).body.messages[0].content;
  assert.equal(printed, sent.length);
  assert.ok(sent.includes("- Working Dir: " + ws.root), "the runtime section names the real folder");
});

test("PIN: the runtime date is today, so a golden never pins it literally", () => {
  const sent = stub.requests.at(-1).body.messages[0].content;
  assert.ok(sent.includes(`- Date: ${new Date().toISOString().slice(0, 10)}`), sent.slice(0, 260));
  assert.ok(sent.includes(`- Node.js: ${process.version}`));
});
