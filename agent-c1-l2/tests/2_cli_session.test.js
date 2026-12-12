// tests/2_cli_session.test.js  (Layer 3 — the real src/cli.js over stdin, stub provider)
// Lesson 1.2's claim is that memory lives in the caller: the CLI appends both halves of
// every turn to messages[] and replays the whole transcript on the next request. These
// tests type at the real readline loop and read the bodies the stub caught.
import test, { before, after } from "node:test";
import assert from "node:assert/strict";
import { makeWorkspace, removeWorkspace } from "./helpers/workspace.js";
import { startStubLLM, chat } from "./helpers/stub_llm.js";
import { makeRunner } from "./helpers/run.js";

const SYSTEM_PROMPT = {
  role: "system",
  content:
    "You are a sharp, concise Node.js engineering assistant running in a developer terminal. Keep answers practical and direct.",
};
const Q1 = "How should I structure a local file analyzer in Node 22?";
const A1 = "Use node:fs/promises with readdir({ withFileTypes: true }) to walk directories recursively.";
const Q2 = "How do I skip node_modules?";
const A2 = "In your Node 22 directory walker, filter out entries where entry.name === \"node_modules\" before recursing.";

const stub = await startStubLLM();
const runCli = makeRunner(stub, { waitForPrompt: true });
let ws;

before(async () => {
  ws = await makeWorkspace();
});
after(async () => {
  await removeWorkspace(ws.root);
  await stub.close();
});

test("a two-turn session prints banner, replies and exits clean", async () => {
  stub.setScript([chat(A1), chat(A2)]);
  const { code, lines, errOut } = await runCli(ws, "src/cli.js", { inputs: [Q1, Q2, "/exit"] });
  assert.equal(errOut, "");
  assert.equal(code, 0);
  assert.equal(lines[0], "Local CLI Agent ready. Commands: /history, /clear, /exit");
  assert.ok(lines.includes(`Agent > ${A1}`), JSON.stringify(lines));
  assert.ok(lines.includes(`Agent > ${A2}`), JSON.stringify(lines));
});

test("the first request is the system prompt plus the question, in that order", async () => {
  stub.reset();
  stub.setScript([chat(A1), chat(A2)]);
  await runCli(ws, "src/cli.js", { inputs: [Q1, Q2, "/exit"] });
  assert.deepEqual(stub.requests[0].body.messages, [SYSTEM_PROMPT, { role: "user", content: Q1 }]);
});

test("the follow-up carries the whole conversation, which is the lesson's point", async () => {
  stub.reset();
  stub.setScript([chat(A1), chat(A2)]);
  await runCli(ws, "src/cli.js", { inputs: [Q1, Q2, "/exit"] });
  const second = stub.requests[1].body.messages;
  assert.deepEqual(
    second.map((m) => [m.role, m.content]),
    [
      ["system", SYSTEM_PROMPT.content],
      ["user", Q1],
      ["assistant", A1],
      ["user", Q2],
    ]
  );
});

test("messages[0] stays the pinned system prompt on every turn", async () => {
  stub.reset();
  stub.setScript(() => chat("fine"));
  await runCli(ws, "src/cli.js", { inputs: ["one", "two", "three", "/exit"] });
  assert.equal(stub.requests.length, 3);
  for (const req of stub.requests) {
    assert.deepEqual(req.body.messages[0], SYSTEM_PROMPT);
  }
});

test("the reply is appended after printing, so the transcript grows by two per turn", async () => {
  stub.reset();
  stub.setScript([chat(A1), chat(A2)]);
  const { lines } = await runCli(ws, "src/cli.js", { inputs: [Q1, Q2, "/history", "/exit"] });
  assert.ok(lines.includes("Messages in context: 5 (including system prompt)"), JSON.stringify(lines));
});

test("/history counts what is in memory and costs no request", async () => {
  stub.reset();
  stub.setScript([chat(A1)]);
  const { lines } = await runCli(ws, "src/cli.js", { inputs: [Q1, "/history", "/history", "/exit"] });
  assert.equal(stub.requests.length, 1, "a slash command never calls the model");
  const at = lines.filter((l) => l.startsWith("Messages in context:"));
  assert.deepEqual(at, [
    "Messages in context: 3 (including system prompt)",
    "Messages in context: 3 (including system prompt)",
  ]);
});

test("/clear drops back to the system prompt alone, and says so", async () => {
  stub.reset();
  stub.setScript([chat(A1), chat(A2)]);
  const { lines } = await runCli(ws, "src/cli.js", { inputs: [Q1, "/clear", "/history", Q2, "/exit"] });
  assert.ok(lines.includes("Conversation state cleared."), JSON.stringify(lines));
  assert.ok(lines.includes("Messages in context: 1 (including system prompt)"));
  // The cleared session starts over: turn 2 no longer mentions turn 1.
  assert.deepEqual(stub.requests[1].body.messages, [SYSTEM_PROMPT, { role: "user", content: Q2 }]);
});

test("blank input is skipped without spending a call", async () => {
  stub.reset();
  stub.setScript([chat(A1)]);
  const { lines } = await runCli(ws, "src/cli.js", { inputs: ["", "   ", Q1, "/exit"] });
  assert.equal(stub.requests.length, 1);
  assert.ok(lines.includes(`Agent > ${A1}`));
});

test("whitespace around a question is trimmed before it reaches the model", async () => {
  stub.reset();
  stub.setScript([chat("ok")]);
  await runCli(ws, "src/cli.js", { inputs: ["  padded question  ", "/exit"] });
  assert.equal(stub.requests[0].body.messages[1].content, "padded question");
});

test("PIN: an unknown slash command is a question like any other", async () => {
  // Only /exit, /clear and /history are recognised; /help goes straight to the provider.
  stub.reset();
  stub.setScript([chat("I can help with that.")]);
  const { lines } = await runCli(ws, "src/cli.js", { inputs: ["/help", "/exit"] });
  assert.equal(stub.requests.length, 1);
  assert.equal(stub.requests[0].body.messages[1].content, "/help");
  assert.ok(lines.includes("Agent > I can help with that."));
});

test("/exit ends the loop without a final call and closes the readline interface", async () => {
  stub.reset();
  stub.setScript([chat(A1)]);
  const { code, out, errOut } = await runCli(ws, "src/cli.js", { inputs: [Q1, "/exit"] });
  assert.equal(code, 0);
  assert.equal(errOut, "");
  assert.equal(stub.requests.length, 1);
  assert.ok(out.endsWith("You > "), "the loop is waiting for input when /exit breaks it");
});

test("typing nothing and closing stdin also ends the process cleanly", async () => {
  stub.reset();
  stub.setScript(() => chat("never asked"));
  const { code, out } = await runCli(ws, "src/cli.js", { inputs: [] });
  assert.equal(stub.requests.length, 0);
  assert.equal(code, 0, out);
});
