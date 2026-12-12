// tests/4_transcript_golden.test.js  (Layer 4 — lesson 1.4 §1-§4 replayed verbatim)
// §3's clean run and §4's forced self-repair are both replayed here. §4 asks the reader to edit
// src/validate.js by hand, so the repair replay patches a fixture copy and proves the sample
// itself has reverted that rule.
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

const ONE_FINDING = {
  projectName: "local-agent",
  runtime: "node",
  scripts: ["cli", "repo-audit"],
  findings: [{ severity: "low", summary: "Workspace uses Node >=22 ESM with zero external dependencies." }],
};
const TWO_FINDINGS = {
  ...ONE_FINDING,
  findings: [
    ONE_FINDING.findings[0],
    { severity: "low", summary: "Secrets stay isolated in .env with .gitignore protection." },
  ],
};

// The exact rule the page tells the reader to paste into validateRepoAudit (§4).
const TEMP_RULE = `    if (data.findings.length < 2) {
      errors.push("\`findings\` must contain at least 2 concrete findings.");
    }`;

const roots = [];
async function loadAudit({ addRule = false } = {}) {
  const ws = await makeWorkspace();
  roots.push(ws.root);

  if (addRule) {
    const target = ws.file("src", "validate.js");
    const original = await fs.readFile(target, "utf8");
    const anchor = "  }\n  return errors;";
    assert.ok(original.includes(anchor), "the sample's validator still has its §4 anchor");
    assert.ok(!original.includes("at least 2 concrete findings"));
    await fs.writeFile(target, original.replace(anchor, `${TEMP_RULE}\n${anchor}`), "utf8");
  }

  const entry = ws.file("src", "structured_agent.js");
  const shipped = await fs.readFile(entry, "utf8");
  const at = shipped.indexOf("const report = await runRepoAudit(");
  await fs.writeFile(entry, shipped.slice(0, at), "utf8");

  process.chdir(ws.root);
  const mod = await import(`${pathToFileURL(entry).href}?g=${roots.length}`);
  process.chdir(path.dirname(ws.root));
  return mod.runRepoAudit;
}

function capture() {
  const logs = [];
  const warns = [];
  const originals = { log: console.log, warn: console.warn, error: console.error };
  console.log = (...args) => logs.push(args.join(" "));
  console.warn = (...args) => warns.push(args.join(" "));
  console.error = (...args) => warns.push(args.join(" "));
  return { logs, warns, restore: () => Object.assign(console, originals) };
}

async function replay(script, { addRule = false } = {}) {
  const runRepoAudit = await loadAudit({ addRule });
  stub.reset();
  stub.setScript(script);
  const sink = capture();
  try {
    const report = await runRepoAudit("Inspect the current repository and return a structured audit.");
    return { report, ...sink };
  } finally {
    sink.restore();
  }
}

after(async () => {
  for (const root of roots) await removeWorkspace(root);
  await stub.close();
});

test("§3: the tool announcements and the pass note come out exactly as printed on the page", async () => {
  const { report, logs, warns } = await replay([
    toolCallMessage("list_dir", { path: "." }, "a1"),
    toolCallMessage("read_file", { path: "package.json" }, "a2"),
    chat(JSON.stringify(ONE_FINDING, null, 2)),
  ]);
  assert.deepEqual(logs, [
    '[Audit Tool] list_dir({"path":"."})',
    '[Audit Tool] read_file({"path":"package.json"})',
    "[Validation] Passed on attempt 1.",
  ]);
  assert.deepEqual(warns, []);
  assert.deepEqual(report.findings, ONE_FINDING.findings);
});

test("§3: the model is shown the real directory listing and the real package.json", async () => {
  await replay([
    toolCallMessage("list_dir", { path: "." }, "b1"),
    toolCallMessage("read_file", { path: "package.json" }, "b2"),
    chat(JSON.stringify(ONE_FINDING)),
  ]);
  const tools = stub.requests.at(-1).body.messages.filter((m) => m.role === "tool");
  assert.equal(tools.length, 2);
  // The fixture copy of the sample, not the reader's own project.
  assert.deepEqual(tools[0].content.split("\n").sort(),
    [".env.example", ".gitignore", "package.json", "README.md", "src/"].sort());
  assert.ok(tools[1].content.includes('"repo-audit"'), tools[1].content.slice(0, 80));
});

test("§4: with the temporary two-finding rule, attempt 1 fails and attempt 2 self-repairs", async () => {
  const { report, logs, warns } = await replay(
    [chat(JSON.stringify(ONE_FINDING, null, 2)), chat(JSON.stringify(TWO_FINDINGS, null, 2))],
    { addRule: true }
  );
  assert.deepEqual(warns, [
    "[Validation] Attempt 1 failed. Asking agent to self-correct:\n- `findings` must contain at least 2 concrete findings.",
  ]);
  assert.deepEqual(logs, ["[Validation] Passed on attempt 2."]);
  assert.equal(report.findings.length, 2);
  assert.equal(
    report.findings[1].summary,
    "Secrets stay isolated in .env with .gitignore protection."
  );
});

test("§4: the repair turn is a tool-free single step, and sees its own rejected JSON", async () => {
  await replay(
    [chat(JSON.stringify(ONE_FINDING)), chat(JSON.stringify(TWO_FINDINGS))],
    { addRule: true }
  );
  const repair = stub.requests[1];
  assert.equal("tools" in repair.body, false);
  const roles = repair.body.messages.map((m) => m.role);
  assert.deepEqual(roles, ["system", "user", "assistant", "user"]);
  assert.ok(repair.body.messages[2].content.includes("zero external dependencies"));
  assert.equal(
    repair.body.messages[3].content,
    "Your JSON failed validation with these exact errors:\n" +
      "- `findings` must contain at least 2 concrete findings.\n" +
      "Return ONLY the corrected raw JSON object matching the schema."
  );
});

test("§4's second finding is true of this sample: .env really is ignored", async () => {
  const gitignore = await readShipped(".gitignore");
  assert.ok(/^\.env$/m.test(gitignore), gitignore);
  assert.ok(/^\.env\./m.test(gitignore), gitignore);
});

test("PIN: the sample has reverted §4's temporary rule", async () => {
  // The page adds it, demonstrates the repair, then says "(you can revert that temporary rule)".
  // Shipped validate.js does not contain it, so a reader who follows §4 changes behaviour.
  const shipped = await readShipped("src/validate.js");
  assert.ok(!shipped.includes("at least 2 concrete findings"), shipped.slice(-260));
  assert.equal(shipped.includes(TEMP_RULE), false);
});

test("PIN: only Phase 2 ships - the page's §1 RAW STRUCTURED OUTPUT file is gone", async () => {
  // §1 walks a starter version that returns the raw string and prints "RAW STRUCTURED OUTPUT:".
  // The shipped file validates and prints "VALIDATED STRUCTURED REPORT:" instead, so a reader
  // comparing step 1 against their editor sees two different programs.
  const shipped = await readShipped("src/structured_agent.js");
  assert.ok(!shipped.includes("RAW STRUCTURED OUTPUT"), "phase 1 does not ship");
  assert.ok(shipped.includes("VALIDATED STRUCTURED REPORT:"));
  assert.ok(shipped.includes("import { parseJsonLoose, validateRepoAudit } from \"./validate.js\";"));
});

test("PIN: the page's report says local-agent, but this sample's package.json says agent-c1-l4", async () => {
  // A model that honestly reads the file it was told to read reports the latter; the transcript's
  // projectName is the name from lessons 1.1-1.3.
  const pkg = JSON.parse(await readShipped("package.json"));
  assert.equal(pkg.name, "agent-c1-l4");
  assert.equal(ONE_FINDING.projectName, "local-agent");
});
