// tests/3_trim_and_failure.test.js  (Layer 3 — lesson 1.2's other two claims)
// trimMessages() is the whole reason a long chat does not blow the context window, and the
// catch outside the while loop is the reason a provider hiccup ends the session. Both are
// asserted against the real src/cli.js, driven over stdin.
import test, { before, after } from "node:test";
import assert from "node:assert/strict";
import { makeWorkspace, removeWorkspace } from "./helpers/workspace.js";
import { startStubLLM, chat } from "./helpers/stub_llm.js";
import { makeRunner } from "./helpers/run.js";

// Built without escape sequences so this file stays literal on every platform.
const NL = String.fromCharCode(10);
const CR = String.fromCharCode(13);

let activeStub;
// The stub only exists once before() runs, so hand the runner a live view of its baseUrl.
const lazyStub = { get baseUrl() { return activeStub.baseUrl; } };
const runCli = makeRunner(lazyStub, { waitForPrompt: true });
let ws;
let long;

before(async () => {
  activeStub = await startStubLLM();
  ws = await makeWorkspace();
  // Answer by echoing back the question number, so every reply is identifiable in a body.
  activeStub.setScript((body) => {
    const last = body.messages.at(-1).content;
    const n = String(last).replace(/^question /, "");
    return chat(`answer ${n}`);
  });
  // Ten turns, /history, two more turns, /history, /exit. The tenth request is the last one
  // that still carries the whole transcript; the eleventh is the first trimmed one.
  const inputs = [];
  for (let i = 1; i <= 10; i++) inputs.push(`question ${i}`);
  inputs.push("/history", "question 11", "question 12", "/history", "/exit");
  long = await runCli(ws, "src/cli.js", { inputs });
});
after(async () => {
  await removeWorkspace(ws.root);
  await activeStub.close();
});

test("twelve questions reach the provider, and the CLI survives all of them", () => {
  assert.equal(activeStub.requests.length, 12);
  assert.equal(long.code, 0);
  assert.equal(long.errOut, "");
});

test("the tenth request still holds all twenty messages, including turn one", () => {
  const tenth = activeStub.requests[9].body.messages;
  assert.equal(tenth.length, 20);
  assert.equal(tenth[1].content, "question 1");
});

test("the eleventh request is cut to the window, and question 1 is gone", () => {
  const eleventh = activeStub.requests[10].body.messages;
  assert.equal(eleventh.length, 21, "MAX_HISTORY_MESSAGES + 1");
  assert.ok(!JSON.stringify(eleventh).includes('"question 1"'), "the oldest question was dropped");
  assert.equal(eleventh.at(-1).content, "question 11", "the newest turn always survives");
});

test("the system prompt is re-pinned, which is what messages[0] is for", () => {
  const eleventh = activeStub.requests[10].body.messages;
  assert.equal(eleventh[0].role, "system");
  assert.match(eleventh[0].content, /^You are a sharp, concise Node\.js engineering assistant/);
  for (const req of activeStub.requests) assert.equal(req.body.messages[0].role, "system");
});

test("PIN: after a trim the transcript opens with an assistant message", () => {
  // [messages[0], ...messages.slice(-20)] keeps the system prompt but leaves the reply to the
  // dropped question as the first conversational turn. Providers accept it; the lesson is quiet
  // on it.
  const eleventh = activeStub.requests[10].body.messages;
  assert.equal(eleventh[1].role, "assistant");
  assert.equal(eleventh[1].content, "answer 1");
});

test("the window slides one turn at a time, it does not snap shut", () => {
  const twelfth = activeStub.requests[11].body.messages;
  assert.equal(twelfth.length, 21);
  assert.ok(twelfth.some((m) => m.content === "question 3"), "the tail is kept");
  assert.ok(!JSON.stringify(twelfth).includes('"question 2"'), "turn two has now aged out");
  assert.ok(!JSON.stringify(twelfth).includes('"answer 1"'), "and its prompt went with it");
});

test("PIN: /history reports the stored array, so it plateaus at 22 and lies by one", () => {
  // trimMessages only reassigns messages on the way out to the provider, so the in-memory
  // array is always one assistant reply longer than the request that was just sent.
  const counts = long.lines.filter((l) => l.startsWith("Messages in context:"));
  assert.deepEqual(counts, [
    "Messages in context: 21 (including system prompt)",
    "Messages in context: 22 (including system prompt)",
  ]);
  assert.equal(activeStub.requests[10].body.messages.length, 21);
});

test("a provider outage prints CLI Error on stderr and exits 1", async () => {
  activeStub.reset();
  activeStub.setScript([{ __status: 503, __body: "no capacity" }]);
  const { code, out, errOut } = await runCli(ws, "src/cli.js", { inputs: ["hello", "/exit"] });
  assert.equal(code, 1);
  assert.equal(errOut.split(CR + NL).join(NL), NL + "CLI Error: HTTP 503: no capacity" + NL);
  assert.ok(out.includes("Local CLI Agent ready."), "the banner is printed before the failure");
});

test("PIN: one failed turn kills the CLI, because the catch is outside the loop", async () => {
  // The try wraps the whole while, so the rejection escapes to main().catch() and the process
  // ends - the second question is never sent.
  activeStub.reset();
  activeStub.setScript([{ __status: 503, __body: "no capacity" }, chat("never seen")]);
  const { code, lines } = await runCli(ws, "src/cli.js", { inputs: ["first", "second", "/exit"] });
  assert.equal(code, 1);
  assert.equal(activeStub.requests.length, 1, "the loop had no chance to ask the second question");
  assert.ok(!lines.some((l) => l.includes("Agent >")), "nothing is printed as a reply");
});

test("a missing LLM_BASE_URL surfaces as a URL parse error, not a crash trace", async () => {
  activeStub.reset();
  activeStub.setScript([chat("unused")]);
  const { code, errOut } = await runCli(ws, "src/cli.js", {
    inputs: ["hello", "/exit"],
    unset: ["LLM_BASE_URL"],
  });
  assert.equal(code, 1);
  assert.match(errOut, /CLI Error: Failed to parse URL from undefined\/chat\/completions/);
  assert.equal(activeStub.requests.length, 0);
});

test("a slash command typed while the provider is down still never calls it", async () => {
  activeStub.reset();
  activeStub.setScript([{ __status: 500, __body: "boom" }]);
  const { code } = await runCli(ws, "src/cli.js", { inputs: ["/history", "/clear", "/exit"] });
  assert.equal(activeStub.requests.length, 0);
  assert.equal(code, 0, "the commands are handled locally, so the session ends on its own terms");
});
