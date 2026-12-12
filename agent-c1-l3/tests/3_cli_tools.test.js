// tests/3_cli_tools.test.js  (Layer 3 — the real src/cli.js, tools and all)
// The CLI is the only place the [Tool]/[Result] transcript exists, and it is also where the
// lesson's omissions show: no trimming any more, and a maxSteps blow-up that ends the session.
// Every spawn runs the shipped src/cli.js with the throwaway fixture as its working directory,
// which is what src/tools.js resolves against.
import test, { before, after } from "node:test";
import assert from "node:assert/strict";
import { makeWorkspace, removeWorkspace } from "./helpers/workspace.js";
import { startStubLLM, chat, toolCallMessage, toolCallsMessage } from "./helpers/stub_llm.js";
import { makeRunner } from "./helpers/run.js";

const stub = await startStubLLM();
const runCli = makeRunner(stub, { waitForPrompt: true });
let ws;

before(async () => {
  ws = await makeWorkspace({
    "notes.md": "safe\nsecond line\n",
    "long.md": "z".repeat(120),
    "src/app.js": "// app\n",
  });
});
after(async () => {
  await removeWorkspace(ws.root);
  await stub.close();
});

const toolLine = (lines, name) => lines.filter((l) => l.startsWith(`  [Tool] ${name}(`));

test("the banner changed with the lesson, and nothing else crashes", async () => {
  stub.reset();
  stub.setScript([chat("hello")]);
  const { code, lines, errOut } = await runCli(ws, "src/cli.js", { inputs: ["hi", "/exit"] });
  assert.equal(code, 0);
  assert.equal(errOut, "");
  assert.equal(lines[0], "Tool-Enabled CLI Agent ready. Commands: /history, /clear, /exit");
});

test("a plain question costs one request and prints no tool lines", async () => {
  stub.reset();
  stub.setScript([chat("no tools needed")]);
  const { lines } = await runCli(ws, "src/cli.js", { inputs: ["what is 2+2?", "/exit"] });
  assert.equal(stub.requests.length, 1);
  assert.ok(lines.includes("Agent > no tools needed"), JSON.stringify(lines));
  assert.ok(!lines.some((l) => l.includes("[Tool]")), JSON.stringify(lines));
});

test("the three tool definitions ride along on the first request", async () => {
  stub.reset();
  stub.setScript([chat("ok")]);
  await runCli(ws, "src/cli.js", { inputs: ["look around", "/exit"] });
  assert.deepEqual(
    stub.requests[0].body.tools.map((t) => t.function.name),
    ["list_dir", "read_file", "get_local_time"]
  );
});

test("a tool turn prints [Tool] with raw args, then [Result]", async () => {
  stub.reset();
  stub.setScript([toolCallMessage("read_file", { path: "notes.md" }, "call_1"), chat("it is safe")]);
  const { code, lines } = await runCli(ws, "src/cli.js", { inputs: ["read notes.md", "/exit"] });
  assert.equal(code, 0);
  assert.ok(lines.includes('  [Tool] read_file({"path":"notes.md"})'), JSON.stringify(lines));
  assert.ok(lines.includes("  [Result] safe"), JSON.stringify(lines));
  assert.ok(lines.includes("Agent > it is safe"));
});

test("the result preview is the first line only, cut at 80 characters", async () => {
  // ev.output.split("\\n")[0].slice(0, 80) - so a multi-line file contributes one row, and a long
  // first line is severed mid-word with no ellipsis.
  stub.reset();
  stub.setScript([toolCallMessage("read_file", { path: "notes.md" }), chat("ok")]);
  const { lines } = await runCli(ws, "src/cli.js", { inputs: ["read notes", "/exit"] });
  assert.ok(lines.includes("  [Result] safe"), JSON.stringify(lines));
  assert.ok(!lines.some((l) => l.includes("second line")), "later lines are never shown");

  stub.reset();
  stub.setScript([toolCallMessage("read_file", { path: "long.md" }), chat("ok")]);
  const longRun = await runCli(ws, "src/cli.js", { inputs: ["read long", "/exit"] });
  const row = longRun.lines.find((l) => l.startsWith("  [Result] "));
  assert.equal(row.length, "  [Result] ".length + 80);
  assert.equal(row.slice(11), "z".repeat(80));
});

test("the page's three-call chain prints six interleaved lines before the answer", async () => {
  stub.reset();
  stub.setScript([
    toolCallsMessage([
      ["list_dir", { path: "src" }],
      ["read_file", { path: "notes.md" }],
      ["get_local_time", {}],
    ]),
    chat("all three checked"),
  ]);
  const { lines } = await runCli(ws, "src/cli.js", {
    inputs: ["what files are in src, what does notes.md say, and what is my local time?", "/exit"],
  });
  const printed = lines.filter((l) => l.startsWith("  [Tool]") || l.startsWith("  [Result]"));
  assert.equal(printed.length, 6, JSON.stringify(printed));
  assert.deepEqual(printed.slice(0, 5), [
    '  [Tool] list_dir({"path":"src"})',
    "  [Result] agent.js",
    '  [Tool] read_file({"path":"notes.md"})',
    "  [Result] safe",
    "  [Tool] get_local_time({})",
  ]);
  assert.match(printed[5], /^  \[Result\] \d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
  assert.ok(lines.includes("Agent > all three checked"), JSON.stringify(lines));
});

test("a tool failure is an observation, so the session survives it", async () => {
  stub.reset();
  stub.setScript([
    toolCallMessage("read_file", { path: "nope.md" }),
    chat("that file is missing, want me to list the folder?"),
  ]);
  const { code, lines } = await runCli(ws, "src/cli.js", { inputs: ["read nope.md", "/exit"] });
  assert.equal(code, 0);
  assert.ok(
    lines.some((l) => l.startsWith("  [Result] Tool Error (read_file): ENOENT")),
    JSON.stringify(lines)
  );
  assert.ok(lines.includes("Agent > that file is missing, want me to list the folder?"));
});

test("an escape attempt prints a denial as the result and keeps going", async () => {
  stub.reset();
  stub.setScript([toolCallMessage("read_file", { path: "../../Windows/win.ini" }), chat("denied")]);
  const { code, lines } = await runCli(ws, "src/cli.js", { inputs: ["read a file outside", "/exit"] });
  assert.equal(code, 0);
  assert.ok(lines.some((l) => l.startsWith("  [Result] Tool Error (read_file): Access denied")), JSON.stringify(lines));
});

test("PIN: /history now counts tool rows too, and still prints only a number", async () => {
  // The page's §3 listing for the same turn shows "Messages in context (7):" followed by seven
  // indexed rows; the sample prints the count alone.
  stub.reset();
  stub.setScript([
    toolCallsMessage([
      ["list_dir", { path: "src" }],
      ["read_file", { path: "notes.md" }],
      ["get_local_time", {}],
    ]),
    chat("done"),
  ]);
  const { lines } = await runCli(ws, "src/cli.js", { inputs: ["three tools please", "/history", "/exit"] });
  assert.ok(lines.includes("Messages in context: 7 (including system prompt)"), JSON.stringify(lines));
  assert.ok(!lines.some((l) => /^\s+\[\d+\] /.test(l)), "no indexed rows in the shipped CLI");
});

test("/clear resets to the system prompt and says \"Cleared.\"", async () => {
  stub.reset();
  stub.setScript([chat("one"), chat("two")]);
  const { lines } = await runCli(ws, "src/cli.js", { inputs: ["one", "/clear", "/history", "two", "/exit"] });
  assert.ok(lines.includes("Cleared."), JSON.stringify(lines));
  assert.ok(lines.includes("Messages in context: 1 (including system prompt)"));
  assert.deepEqual(stub.requests[1].body.messages.map((m) => m.role), ["system", "user"]);
});

test("PIN: lesson 1.2's trimming is gone, so context grows without a ceiling", async () => {
  // 12 plain turns -> the last request carries 1 system + 12 user + 11 assistant = 24 messages,
  // and the 13th would carry 26. Nothing in src/cli.js trims any more.
  stub.reset();
  stub.setScript(() => chat("fine"));
  const inputs = [];
  for (let i = 1; i <= 12; i++) inputs.push(`question ${i}`);
  inputs.push("/history", "/exit");
  const { code, lines } = await runCli(ws, "src/cli.js", { inputs });
  assert.equal(code, 0);
  assert.equal(stub.requests.length, 12);
  assert.equal(stub.requests[11].body.messages.length, 24);
  assert.ok(stub.requests[11].body.messages.some((m) => m.content === "question 1"), "nothing aged out");
  assert.ok(lines.includes("Messages in context: 25 (including system prompt)"), JSON.stringify(lines));
});

test("hitting maxSteps kills the CLI with Error: and exit code 1", async () => {
  // Eight tool calls, no final answer: the loop throws, cli.js has no per-turn catch.
  stub.reset();
  stub.setScript([
    ...Array.from({ length: 8 }, () => toolCallMessage("get_local_time", {})),
    chat("never reached"),
  ]);
  const { code, errOut, lines } = await runCli(ws, "src/cli.js", { inputs: ["loop forever", "/exit"] });
  assert.notEqual(code, 0, "the turn is fatal, not recoverable");
  assert.ok(errOut.startsWith("Error: Agent reached maxSteps (8) without a final answer."), errOut);
  assert.equal(stub.requests.length, 8);
  assert.equal(toolLine(lines, "get_local_time").length, 8);
  assert.ok(!lines.some((l) => l.startsWith("Agent >")), "no answer is printed for the failed turn");
});

test("PIN: how that exit surfaces depends on pipe timing, not on the error", async () => {
  // The catch prints its line and calls process.exit(1). When libuv is still closing the stdin
  // handle at that moment, Windows aborts instead: exit code 0xC0000409 (3221226505) plus an
  // "Assertion failed: !(handle->flags & UV_HANDLE_CLOSING)" line. Same run twice, so accept
  // whichever the platform picks - but pin that the message always arrives.
  stub.reset();
  stub.setScript(() => toolCallMessage("get_local_time", {}));
  const { code, errOut } = await runCli(ws, "src/cli.js", { inputs: ["loop forever"] });
  assert.ok([1, 3221226505].includes(code), `unexpected exit code ${code}`);
  assert.ok(errOut.includes("Error: Agent reached maxSteps (8) without a final answer."), errOut);
  if (code !== 1) {
    assert.match(errOut, /Assertion failed: !\(handle->flags & UV_HANDLE_CLOSING\)/);
  }
});

test("a provider outage mid-turn ends the session the same way", async () => {
  stub.reset();
  stub.setScript([{ __status: 503, __body: "no capacity" }]);
  const { code, errOut } = await runCli(ws, "src/cli.js", { inputs: ["hello", "/exit"] });
  assert.equal(code, 1);
  assert.equal(errOut.replace(/\r\n/g, "\n"), "Error: HTTP 503: no capacity\n");
});
