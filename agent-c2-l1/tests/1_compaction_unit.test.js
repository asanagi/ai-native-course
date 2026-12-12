// tests/1_compaction_unit.test.js  (Layer 1 + 2 — lesson 2.1 delta: src/compaction.js)
// The 51 new lines are the whole lesson: a threshold gate, a turn-boundary guard, a
// transcript formatter and one rebuilt window. callLLM is real, so llm.js's
// module-load env snapshot is filled from the local stub before the import below.
import test from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { PKG_ROOT } from "./helpers/workspace.js";
import { startStubLLM, toolCallsMessage } from "./helpers/stub_llm.js";

const stub = await startStubLLM();
process.env.LLM_BASE_URL = stub.baseUrl;
process.env.LLM_API_KEY = "sk-test-123";
process.env.LLM_MODEL = "stub-chat";

const { compactMessages, isSummaryMessage, SUMMARY_PREFIX } = await import(
  pathToFileURL(path.join(PKG_ROOT, "src", "compaction.js")).href
);

test.after(async () => {
  await stub.close();
  delete process.env.LLM_BASE_URL;
  delete process.env.LLM_API_KEY;
  delete process.env.LLM_MODEL;
});

const sys = (content = "SYSTEM RULE") => ({ role: "system", content });
const user = (content) => ({ role: "user", content });
const asst = (content) => ({ role: "assistant", content });

// One tool-using turn, shaped exactly like agent.js pushes it: an assistant
// tool_calls message followed by one role:"tool" message per call, then the answer.
function toolTurn(calls, finalText = "done") {
  const assistant = toolCallsMessage(calls);
  const results = assistant.tool_calls.map((c) => ({
    role: "tool",
    tool_call_id: c.id,
    content: `output of ${c.function.name}`,
  }));
  return [assistant, ...results, asst(finalText)];
}

// The window the lesson drives with: system + Turn 1 facts + a two-call Turn 2.
function busyWindow() {
  return [
    sys(),
    user("we are building PulseMetrics on port 4040, never suggest Express"),
    asst("Got it."),
    user("List the files in src and read package.json"),
    ...toolTurn([
      ["list_dir", { path: "src" }],
      ["read_file", { path: "package.json" }],
    ], "Here are the scripts."),
  ];
}

function transcriptSent() {
  const last = stub.requests.at(-1);
  assert.ok(last, "no summarization request was made");
  return last.body;
}

// Lesson 2.1's headline invariant: a kept tail may never hold a role:"tool" output
// whose assistant tool_calls message was summarized away (that is the HTTP 400 crash).
function assertToolPairsIntact(messages) {
  const ids = messages.flatMap((m) => (m.tool_calls || []).map((c) => c.id));
  const orphans = messages.filter((m) => m.role === "tool" && !ids.includes(m.tool_call_id));
  assert.deepEqual(
    orphans.map((m) => m.tool_call_id),
    [],
    `orphaned tool outputs survived compaction: ${JSON.stringify(messages.map((m) => m.role))}`
  );
  for (const id of ids) {
    assert.ok(
      messages.some((m) => m.role === "tool" && m.tool_call_id === id),
      `tool_calls ${id} lost its result message`
    );
  }
}

test("PIN: the window is a one-line contract, so pin the prefix exactly", () => {
  assert.equal(SUMMARY_PREFIX, "[Conversation Summary]:\n");
});

test("isSummaryMessage only accepts a system message carrying the prefix", () => {
  assert.equal(isSummaryMessage({ role: "system", content: `${SUMMARY_PREFIX}- facts` }), true);
  assert.equal(isSummaryMessage({ role: "system", content: "You are a helpful agent." }), false);
  assert.equal(isSummaryMessage({ role: "user", content: `${SUMMARY_PREFIX}- facts` }), false);
  assert.equal(isSummaryMessage({ role: "assistant", content: null }), false);
  assert.equal(isSummaryMessage({ role: "system" }), false);
  assert.equal(isSummaryMessage(null), false);
  assert.equal(isSummaryMessage(undefined), false);
});

test("at the threshold nothing is summarized and the provider is not called", async () => {
  // 7 messages with maxMessages = 6: `length <= maxMessages + 1` returns early, which
  // is why the CLI's note says "compact at 6 non-system messages".
  const messages = [sys(), user("a"), asst("b"), user("c"), asst("d"), user("e"), asst("f")];
  stub.reset();
  const out = await compactMessages(messages, { maxMessages: 6, keepRecent: 2 });
  assert.equal(out, messages, "the array must be returned by identity, not copied");
  assert.equal(stub.requests.length, 0);
});

test("one message past the threshold folds the aged turns into a summary", async () => {
  stub.setScript([{ role: "assistant", content: "- PulseMetrics, port 4040, no Express" }]);
  const messages = busyWindow();
  const out = await compactMessages(messages, { maxMessages: 6, keepRecent: 2 });
  assert.equal(messages.length, 8);
  assert.equal(out.length, 7, `expected 8 -> 7 like the lesson transcript, got ${out.length}`);
  assert.equal(out[0], messages[0], "the system prompt must stay pinned at index 0");
  assert.equal(out[1].role, "system", "the checkpoint must be a system message");
  assert.equal(isSummaryMessage(out[1]), true);
  assert.equal(out[1].content, `${SUMMARY_PREFIX}- PulseMetrics, port 4040, no Express`);
  assertToolPairsIntact(out);
  stub.setScript(null);
});

test("the guard walks back over tool traffic so the tail starts on a user turn", async () => {
  stub.setScript([{ role: "assistant", content: "- summary" }]);
  const out = await compactMessages(busyWindow(), { maxMessages: 6, keepRecent: 2 });
  // keepRecent = 2 lands inside Turn 2's tool chain, so the guard retreats to its user prompt.
  assert.equal(out[2].role, "user");
  assert.equal(out[2].content, "List the files in src and read package.json");
  assert.deepEqual(
    out.slice(2).map((m) => m.role),
    ["user", "assistant", "tool", "tool", "assistant"]
  );
  stub.setScript(null);
});

test("PIN: a tail with no user message cannot be split, so nothing is compacted", async () => {
  // The guard stops at index 1 rather than cutting a turn in half, and `splitIdx <= 1`
  // means this long tool run is returned untouched (and costs no summarization call).
  const messages = [
    sys(),
    user("go"),
    ...toolTurn([["list_dir", { path: "src" }]]),
    ...toolTurn([["read_file", { path: "package.json" }]]),
  ];
  stub.reset();
  const out = await compactMessages(messages, { maxMessages: 4, keepRecent: 2 });
  assert.equal(out, messages);
  assert.equal(stub.requests.length, 0);
});

test("keepRecent larger than the conversation is clamped, not crashed", async () => {
  const messages = [sys(), user("a"), asst("b"), user("c"), asst("d")];
  stub.reset();
  const out = await compactMessages(messages, { maxMessages: 2, keepRecent: 20 });
  assert.equal(out, messages, "Math.max(1, ...) leaves splitIdx at 1, which is not splittable");
  assert.equal(stub.requests.length, 0);
});

test("the options are optional: the defaults are maxMessages 6, keepRecent 2", async () => {
  stub.setScript([{ role: "assistant", content: "- summary" }]);
  const explicit = await compactMessages(busyWindow(), { maxMessages: 6, keepRecent: 2 });
  const defaulted = await compactMessages(busyWindow());
  assert.deepEqual(
    defaulted.map((m) => m.role),
    explicit.map((m) => m.role)
  );
  assert.equal(defaulted.length, 7);
  stub.setScript(null);
});

test("PIN: the summarization request carries no tools, so it cannot answer with a call", async () => {
  stub.setScript([{ role: "assistant", content: "- summary" }]);
  await compactMessages(busyWindow(), { maxMessages: 6, keepRecent: 2 });
  const body = transcriptSent();
  assert.equal(body.tools, undefined, "llm.js must omit tools for a summary call");
  assert.equal(body.messages.length, 2);
  assert.equal(body.messages[0].role, "system");
  assert.equal(body.messages[1].role, "user");
  assert.match(
    body.messages[0].content,
    /Preserve all user facts, project names, ports, file paths, decisions, and tool findings/
  );
  assert.match(body.messages[0].content, /Merge any prior summary cleanly/);
  stub.setScript(null);
});

test("the transcript names tool calls instead of pasting their payloads", async () => {
  stub.setScript([{ role: "assistant", content: "- summary" }]);
  await compactMessages(busyWindow(), { maxMessages: 6, keepRecent: 2 });
  const transcript = transcriptSent().messages[1].content;
  // Only the aged Turn 1 reaches the model, and it had no tool calls at all.
  assert.equal(transcript, "USER: we are building PulseMetrics on port 4040, never suggest Express\nASSISTANT: Got it.");
  assert.ok(!transcript.includes("output of list_dir"));
  stub.setScript(null);
});

test("aged tool turns are flattened to ASSISTANT [tool_calls]: a, b", async () => {
  stub.setScript([{ role: "assistant", content: "- summary" }]);
  // Two quiet turns later the tool chain has aged out of the kept window, so it reaches
  // the model as names plus tool outputs instead of raw payloads.
  const grown = [...busyWindow(), user("thanks"), asst("welcome")];
  const out = await compactMessages(grown, { maxMessages: 6, keepRecent: 2 });
  assert.deepEqual(
    out.map((m) => m.role),
    ["system", "system", "user", "assistant"],
    `got ${JSON.stringify(out.map((m) => m.role))}`
  );
  const transcript = transcriptSent().messages[1].content;
  assert.ok(
    transcript.includes("ASSISTANT [tool_calls]: list_dir, read_file"),
    `got: ${JSON.stringify(transcript)}`
  );
  assert.ok(transcript.includes("TOOL: output of list_dir"));
  assert.ok(transcript.includes("TOOL: output of read_file"));
  assertToolPairsIntact(out);
  stub.setScript(null);
});

test("PIN: messages with no content still take up a transcript line", async () => {
  stub.setScript([{ role: "assistant", content: "- summary" }]);
  const messages = [sys(), { role: "assistant" }, user("c"), asst("d"), user("e"), asst("f"), user("g"), asst("h")];
  await compactMessages(messages, { maxMessages: 4, keepRecent: 2 });
  const transcript = transcriptSent().messages[1].content;
  assert.ok(transcript.startsWith("ASSISTANT: \nUSER: c"), `got: ${JSON.stringify(transcript)}`);
  stub.setScript(null);
});

test("a rolling fold sends the previous checkpoint into the next summary", async () => {
  stub.setScript([{ role: "assistant", content: "- merged facts" }]);
  const once = await compactMessages(busyWindow(), { maxMessages: 6, keepRecent: 2 });
  stub.reset();
  stub.setScript([{ role: "assistant", content: "- merged facts" }]);
  // Grow the folded window until it crosses the threshold again; the old checkpoint now
  // sits inside olderMessages, so it is merged rather than stacked.
  const grown = [
    ...once,
    user("what about the test port?"),
    asst("4040."),
    user("and the library rule?"),
    asst("never Express."),
  ];
  const twice = await compactMessages(grown, { maxMessages: 6, keepRecent: 2 });
  const transcript = transcriptSent().messages[1].content;
  assert.ok(transcript.includes("[Conversation Summary]:"), `prior summary missing: ${JSON.stringify(transcript)}`);
  assert.equal(twice.filter(isSummaryMessage).length, 1, "compaction must keep exactly one checkpoint");
  assert.equal(isSummaryMessage(twice[1]), true);
  assert.equal(twice[1].content, `${SUMMARY_PREFIX}- merged facts`);
  assertToolPairsIntact(twice);
  stub.setScript(null);
});

test("summary text is trimmed, and an empty reply still yields a valid checkpoint", async () => {
  stub.setScript([{ role: "assistant", content: "\n  - facts with padding  \n" }]);
  const out = await compactMessages(busyWindow(), { maxMessages: 6, keepRecent: 2 });
  assert.equal(out[1].content, `${SUMMARY_PREFIX}- facts with padding`);
  // A provider that answers with a tool call instead of prose leaves content undefined.
  stub.setScript([toolCallsMessage([["summarize", {}]])]);
  const empty = await compactMessages(busyWindow(), { maxMessages: 6, keepRecent: 2 });
  assert.equal(empty[1].content, SUMMARY_PREFIX);
  assert.equal(isSummaryMessage(empty[1]), true, "PIN: the bare prefix still counts as a checkpoint");
  stub.setScript(null);
});

test("compactMessages never mutates the caller's array", async () => {
  stub.setScript([{ role: "assistant", content: "- summary" }]);
  const messages = busyWindow();
  const snapshot = [...messages];
  const out = await compactMessages(messages, { maxMessages: 6, keepRecent: 2 });
  assert.notEqual(out, messages);
  assert.equal(messages.length, 8, "the input window must be left alone");
  assert.deepEqual(messages, snapshot);
  assert.equal(out[0], messages[0], "but the pinned system message is the same object");
  assert.equal(out.at(-1), messages.at(-1), "and so is every kept recent message");
  stub.setScript(null);
});

test("a summarization outage rejects and leaves the window usable", async () => {
  stub.setScript([{ __status: 500, __body: "provider down" }]);
  const messages = busyWindow();
  await assert.rejects(
    () => compactMessages(messages, { maxMessages: 6, keepRecent: 2 }),
    /HTTP 500/
  );
  assert.equal(messages.length, 8, "a failed compaction must not eat the history");
  stub.setScript(null);
});
