// tests/3_repo_audit_process.test.js  (Layer 3 — the self-running script, as npm run repo-audit runs it)
// src/structured_agent.js has no export-only path: it audits on import and prints the report. This
// file spawns it for real, with a fixture folder as the workspace being audited.
import test, { before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";
import { makeWorkspace, removeWorkspace, PKG_ROOT, readShipped } from "./helpers/workspace.js";
import { startStubLLM, chat, toolCallMessage } from "./helpers/stub_llm.js";
import { makeRunner } from "./helpers/run.js";

const REPORT = {
  projectName: "local-agent",
  runtime: "node",
  scripts: ["cli", "repo-audit"],
  findings: [{ severity: "low", summary: "Workspace uses Node >=22 ESM with zero external dependencies." }],
};
const GOOD = chat(JSON.stringify(REPORT));
const BAD = chat(JSON.stringify({ ...REPORT, runtime: "rust", findings: [{ severity: "critical", summary: "Bad enum value here." }] }));

const stub = await startStubLLM();
const runAudit = makeRunner(stub);
let ws;

before(async () => {
  ws = await makeWorkspace();
});
after(async () => {
  await removeWorkspace(ws.root);
  await stub.close();
});

test("npm run repo-audit is wired to the self-running script", async () => {
  const pkg = JSON.parse(await readShipped("package.json"));
  assert.deepEqual(Object.keys(pkg.scripts), ["cli", "repo-audit"]);
  assert.equal(pkg.scripts["repo-audit"], "node --env-file=.env src/structured_agent.js");
});

test("a clean audit prints two tool lines, the pass note, and the report", async () => {
  stub.reset();
  stub.setScript([toolCallMessage("list_dir", { path: "." }, "c1"), GOOD]);
  const { code, out, errOut } = await runAudit(ws, "src/structured_agent.js");
  assert.equal(code, 0, errOut);
  assert.equal(errOut, "");
  const normalised = out.replace(/\r\n/g, "\n");
  assert.ok(normalised.includes('[Audit Tool] list_dir({"path":"."})\n'), normalised);
  assert.ok(normalised.includes("[Validation] Passed on attempt 1.\n"), normalised);
  assert.ok(
    normalised.endsWith("\nVALIDATED STRUCTURED REPORT:\n " + JSON.stringify(REPORT, null, 2) + "\n"),
    normalised.slice(-400)
  );
});

test("the report on screen is the validated object, re-serialised with two-space indent", async () => {
  stub.reset();
  stub.setScript([toolCallMessage("read_file", { path: "package.json" }, "c2"), GOOD]);
  const { out } = await runAudit(ws, "src/structured_agent.js");
  const printed = JSON.parse(out.slice(out.indexOf("VALIDATED STRUCTURED REPORT:") + "VALIDATED STRUCTURED REPORT:".length).trim());
  assert.deepEqual(printed, REPORT);
  // Key order comes from the model's JSON, not from the schema hint.
  assert.deepEqual(Object.keys(printed), ["projectName", "runtime", "scripts", "findings"]);
});

test("the audit really reads the workspace it was started in", async () => {
  // cwd is the fixture, so list_dir sees the sample copy and nothing else.
  stub.reset();
  stub.setScript([toolCallMessage("list_dir", { path: "." }, "c3"), GOOD]);
  await runAudit(ws, "src/structured_agent.js");
  const toolMsg = stub.requests.at(-1).body.messages.find((m) => m.role === "tool");
  assert.deepEqual(toolMsg.content.split("\n").sort(), [
    ".env.example", ".gitignore", "README.md", "package.json", "src/",
  ].sort());
});

test("a self-corrected audit still exits 0, with the complaint on stderr", async () => {
  stub.reset();
  stub.setScript([BAD, GOOD]);
  const { code, out, errOut } = await runAudit(ws, "src/structured_agent.js");
  assert.equal(code, 0);
  assert.match(errOut, /\[Validation\] Attempt 1 failed\. Asking agent to self-correct:/);
  assert.ok(out.includes("[Validation] Passed on attempt 2."), out);
  assert.ok(out.includes("VALIDATED STRUCTURED REPORT:"));
});

test("PIN: a fenced reply from the model never reaches the printed report", async () => {
  // parseJsonLoose strips the fences before validation, and what is printed is the parsed object,
  // so the fences the page shows in §1's raw output cannot leak downstream.
  stub.reset();
  stub.setScript([chat("```json\n" + JSON.stringify(REPORT) + "\n```")]);
  const { code, out } = await runAudit(ws, "src/structured_agent.js");
  assert.equal(code, 0);
  assert.ok(!out.includes("```"), out);
});

test("an audit that never validates dies with an unhandled rejection, not a clean message", async () => {
  stub.reset();
  stub.setScript([BAD, BAD, BAD]);
  const { code, out, errOut } = await runAudit(ws, "src/structured_agent.js");
  assert.notEqual(code, 0);
  assert.ok(!out.includes("VALIDATED STRUCTURED REPORT:"), out);
  assert.match(errOut, /Structured output failed after 3 attempts:/);
  assert.match(errOut, /- `runtime` must be one of:/);
});

test("PIN: there is no catch on the self-run, so the stack trace is part of the UX", async () => {
  // Unlike cli.js, which prints "Error: <message>" and exits, this file lets the rejection escape:
  // Node prints the error plus an internal stack. A reader copying §3's file gets that too.
  stub.reset();
  stub.setScript([BAD, BAD, BAD]);
  const { errOut } = await runAudit(ws, "src/structured_agent.js");
  assert.match(errOut, /at .*structured_agent\.js|top-level|Uncaught/i, errOut.slice(-500));
});

test("a missing LLM_BASE_URL fails the audit before any tool runs", async () => {
  stub.reset();
  stub.setScript([GOOD]);
  const { code, errOut } = await runAudit(ws, "src/structured_agent.js", { unset: ["LLM_BASE_URL"] });
  assert.notEqual(code, 0);
  assert.match(errOut, /Failed to parse URL from undefined\/chat\/completions/);
  assert.equal(stub.requests.length, 0);
});

test("lesson 1.4 touched nothing that lesson 1.3 shipped", async (t) => {
  // The whole delta is validate.js + structured_agent.js + the new npm script; the four files it
  // builds on are byte-identical to the previous sample.
  const previous = path.resolve(PKG_ROOT, "..", "agent-c1-l3", "src");
  try {
    await fs.stat(previous);
  } catch {
    t.skip("agent-c1-l3 is not checked out beside this sample");
    return;
  }
  for (const name of ["agent.js", "llm.js", "tools.js", "cli.js"]) {
    const here = (await readShipped(`src/${name}`)).replace(/\r\n/g, "\n");
    const there = (await fs.readFile(path.join(previous, name), "utf8")).replace(/\r\n/g, "\n");
    assert.equal(here, there, `${name} changed between 1.3 and 1.4`);
  }
  assert.deepEqual((await fs.readdir(path.join(PKG_ROOT, "src"))).sort(), [
    "agent.js", "cli.js", "llm.js", "structured_agent.js", "tools.js", "validate.js",
  ]);
});
