// tests/2_audit_repair_loop.test.js  (Layer 2 — src/structured_agent.js against the stub)
// The shipped file runs itself on import, so every test here works on a fixture copy whose last
// two lines were removed (and asserted to have been there), which lets runRepoAudit be imported
// and driven turn by turn.
import test, { after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { makeWorkspace, removeWorkspace, readShipped } from "./helpers/workspace.js";
import { startStubLLM, chat, toolCallMessage } from "./helpers/stub_llm.js";

const stub = await startStubLLM();
process.env.LLM_BASE_URL = stub.baseUrl;
process.env.LLM_API_KEY = "sk-test-123";
process.env.LLM_MODEL = "stub-chat";

const SELF_RUN_MARKER = "const report = await runRepoAudit(";
const GOOD_JSON = JSON.stringify({
  projectName: "local-agent",
  runtime: "node",
  scripts: ["cli", "repo-audit"],
  findings: [{ severity: "low", summary: "Workspace uses Node >=22 ESM." }],
});
const BAD_JSON = JSON.stringify({
  projectName: "local-agent",
  runtime: "rust",
  scripts: ["cli"],
  findings: [{ severity: "critical", summary: "Uses a runtime this schema does not know." }],
});

const roots = [];
async function loadAudit(files = {}) {
  const ws = await makeWorkspace(files);
  roots.push(ws.root);
  const target = ws.file("src", "structured_agent.js");
  const shipped = await fs.readFile(target, "utf8");
  const at = shipped.indexOf(SELF_RUN_MARKER);
  assert.ok(at > 0, "the sample is expected to keep its self-running tail");
  await fs.writeFile(target, shipped.slice(0, at), "utf8");
  // agent.js -> tools.js freezes process.cwd(), and llm.js reads the env at load.
  process.chdir(ws.root);
  const mod = await import(`${pathToFileURL(target).href}?n=${roots.length}`);
  process.chdir(path.dirname(ws.root));
  return { ws, exports: Object.keys(mod), runRepoAudit: mod.runRepoAudit };
}

// structured_agent.js talks through console.log/warn, so each run collects them.
function capture() {
  const logs = [];
  const warns = [];
  const originals = { log: console.log, warn: console.warn, error: console.error };
  console.log = (...args) => logs.push(args.join(" "));
  console.warn = (...args) => warns.push(args.join(" "));
  console.error = (...args) => warns.push(args.join(" "));
  return {
    logs,
    warns,
    restore: () => Object.assign(console, originals),
  };
}

async function audit(script, options, files) {
  const { runRepoAudit } = await loadAudit(files);
  stub.reset();
  stub.setScript(script);
  const sink = capture();
  try {
    const report = await runRepoAudit("Inspect the current repository and return a structured audit.", options);
    return { report, ...sink };
  } finally {
    sink.restore();
  }
}

after(async () => {
  for (const root of roots) await removeWorkspace(root);
  await stub.close();
});

test("runRepoAudit is the only thing the module exports", async () => {
  const { exports, runRepoAudit } = await loadAudit();
  assert.equal(typeof runRepoAudit, "function");
  assert.deepEqual(exports, ["runRepoAudit"]);
});

test("a valid reply is returned as a typed object, not a string", async () => {
  const { report, logs } = await audit([chat(GOOD_JSON)]);
  assert.equal(typeof report, "object");
  assert.equal(report.projectName, "local-agent");
  assert.deepEqual(report.scripts, ["cli", "repo-audit"]);
  assert.equal(report.findings[0].severity, "low");
  assert.deepEqual(logs, ["[Validation] Passed on attempt 1."]);
  assert.equal(stub.requests.length, 1, "no repair was needed");
});

test("the system prompt is the schema hint plus the raw-JSON order", async () => {
  await audit([chat(GOOD_JSON)]);
  const [system, user] = stub.requests[0].body.messages;
  assert.equal(system.role, "system");
  assert.ok(system.content.startsWith("You are a code auditing agent."));
  assert.ok(system.content.includes("output ONLY raw valid JSON matching this schema:"));
  assert.ok(system.content.endsWith('  "findings": [{ "severity": "low | medium | high", "summary": "string" }]\n}'));
  assert.equal(user.content, "Inspect the current repository and return a structured audit.");
});

test("markdown fences do not even cost a repair attempt", async () => {
  const { report, logs } = await audit([chat("```json\n" + GOOD_JSON + "\n```")]);
  assert.equal(report.runtime, "node");
  assert.deepEqual(logs, ["[Validation] Passed on attempt 1."]);
  assert.equal(stub.requests.length, 1);
});

test("phase 1 inspects the repository with real tools and announces each call", async () => {
  const { report, logs } = await audit(
    [toolCallMessage("list_dir", { path: "." }, "c1"), chat(GOOD_JSON)],
    undefined,
    { "notes.md": "hello\n" }
  );
  assert.equal(report.projectName, "local-agent");
  assert.equal(logs[0], '[Audit Tool] list_dir({"path":"."})');
  assert.equal(stub.requests.length, 2);
  // The audit prints the call but never the observation, unlike cli.js.
  assert.ok(!logs.some((l) => l.includes("hello")), JSON.stringify(logs));
  assert.ok(!logs.some((l) => l.startsWith("[Audit Result")) , "no result line exists");
});

test("PIN: the audit tool list is the same three tools, and get_local_time is still offered", async () => {
  // Nothing narrows the toolbox for an audit, so a model that wants the clock can still ask for it.
  await audit([chat(GOOD_JSON)]);
  assert.deepEqual(
    stub.requests[0].body.tools.map((t) => t.function.name),
    ["list_dir", "read_file", "get_local_time"]
  );
});

test("a bad field is fed back verbatim and repaired on attempt 2", async () => {
  const { report, warns, logs } = await audit([chat(BAD_JSON), chat(GOOD_JSON)]);
  assert.equal(report.runtime, "node");
  assert.deepEqual(logs, ["[Validation] Passed on attempt 2."]);
  assert.equal(warns.length, 1);
  assert.match(warns[0], /^\[Validation\] Attempt 1 failed\. Asking agent to self-correct:/);
  assert.ok(warns[0].includes("- `runtime` must be one of: 'node', 'go', 'python', 'unknown'."), warns[0]);
  assert.ok(warns[0].includes("- findings[0].severity must be 'low' | 'medium' | 'high'."), warns[0]);

  const repair = stub.requests[1].body.messages.at(-1);
  assert.equal(repair.role, "user");
  assert.equal(
    repair.content,
    "Your JSON failed validation with these exact errors:\n" +
      "- `runtime` must be one of: 'node', 'go', 'python', 'unknown'.\n" +
      "- findings[0].severity must be 'low' | 'medium' | 'high'.\n" +
      "Return ONLY the corrected raw JSON object matching the schema."
  );
});

test("the model sees its own rejected JSON in the transcript it is corrected against", async () => {
  await audit([chat(BAD_JSON), chat(GOOD_JSON)]);
  const roles = stub.requests[1].body.messages.map((m) => m.role);
  assert.deepEqual(roles, ["system", "user", "assistant", "user"]);
  assert.equal(stub.requests[1].body.messages[2].content, BAD_JSON);
});

test("the repair call turns the tools off, which is the lesson's separate-phases point", async () => {
  await audit([chat(BAD_JSON), chat(GOOD_JSON)]);
  // Phase 1 offered tools; the repair request carries no tools key at all.
  assert.equal("tools" in stub.requests[0].body, true);
  assert.equal("tools" in stub.requests[1].body, false);
});

test("broken JSON syntax becomes an observation with the parser's own message", async () => {
  const { warns } = await audit([chat("{ not json at all"), chat(GOOD_JSON)]);
  assert.match(warns[0], /- Invalid JSON syntax: /, warns[0]);
  assert.ok(stub.requests[1].body.messages.at(-1).content.includes("Invalid JSON syntax:"));
});

test("two repairs are allowed by default, and the third failure throws", async () => {
  await assert.rejects(
    () => audit([chat(BAD_JSON), chat(BAD_JSON), chat(BAD_JSON)]).then((r) => r.report),
    (err) => {
      assert.ok(err.message.startsWith("Structured output failed after 3 attempts:\n"), err.message);
      assert.ok(err.message.includes("- `runtime` must be one of:"), err.message);
      return true;
    }
  );
  assert.equal(stub.requests.length, 3, "attempt 1 plus two repairs");
});

test("PIN: maxRepairs: 0 produces the message \"failed after 1 attempts\"", async () => {
  await assert.rejects(
    () => audit([chat(BAD_JSON)], { maxRepairs: 0 }).then((r) => r.report),
    /^Error: Structured output failed after 1 attempts:/
  );
  assert.equal(stub.requests.length, 1);
});

test("phase 1 gets 14 steps, as the page's note promises", async () => {
  // A model that never stops tool-calling burns the whole budget before the audit throws.
  await assert.rejects(
    () => audit(() => toolCallMessage("list_dir", { path: "." })).then((r) => r.report),
    /^Error: Agent reached maxSteps \(14\) without a final answer\.$/
  );
  assert.equal(stub.requests.length, 14);
});

test("PIN: a repair turn that asks for a tool aborts the whole audit", async () => {
  // runAgentTurn is called with maxSteps: 1 here, so the tool runs, no second call is possible,
  // and the loop's error escapes instead of another repair being attempted.
  await assert.rejects(
    () => audit([chat(BAD_JSON), toolCallMessage("list_dir", { path: "." })]).then((r) => r.report),
    /^Error: Agent reached maxSteps \(1\) without a final answer\.$/
  );
  assert.equal(stub.requests.length, 2);
});

test("the shipped structured_agent.js ends by running itself", async () => {
  // That tail is why every test above imports a trimmed copy: `npm run repo-audit` is the only
  // way to exercise the file as shipped, which tests/3 does.
  const shipped = await readShipped("src/structured_agent.js");
  assert.ok(shipped.includes(SELF_RUN_MARKER), shipped.slice(-200));
  assert.ok(shipped.trimEnd().endsWith('console.log("\\nVALIDATED STRUCTURED REPORT:\\n", JSON.stringify(report, null, 2));'));
});
