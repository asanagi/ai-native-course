// tests/4_transcript_golden.test.js  (Layer 3 + 4 — lesson 2.4 "Verify Progressive Disclosure")
// Replays lesson_page.md §4 step by step against the real src/cli.js: /skills, /context,
// a general question with zero tool calls, then the security-audit task where load_skill
// must fire before the file tools. Every claim is either terminal output or a request the
// stub provider caught.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";
import { makeWorkspace, removeWorkspace, PKG_ROOT } from "./helpers/workspace.js";
import { makeCliRunner, blockAfter } from "./helpers/cli.js";
import { startStubLLM, llmRouter, toolCallMessage } from "./helpers/stub_llm.js";

// lesson2_4/lesson_page.md §1, quoted verbatim.
const LESSON_SKILL = `---
name: security-audit
description: Audit Node.js code for secret leaks, SQL risks & path escapes.
---

# Security Audit Workflow

Follow these steps whenever inspecting code for security issues:
1. Check file path helpers for directory traversal or missing \`..\` guards.
2. Flag hardcoded API keys, tokens, passwords, or \`.env\` leaks.
3. Verify SQL queries use parameterized placeholders (\`$1\`), never strings.
4. Report exact file paths, findings, and severity (\`low | med | high\`).
`;

const DB_QUESTION = "Which database does our project use?";
const DB_ANSWER = "PostgreSQL 16 only.";
const AUDIT_QUESTION = "Run a security audit on src/tools.js and check path handling.";
const AUDIT_ANSWER =
  "Path handling is guarded by resolveSafePath; no hardcoded secrets; SQL is not used here. Severity: low.";

const stub = await startStubLLM();
const runCli = makeCliRunner(stub);
const ws = await makeWorkspace({});
const made = [ws.root];

test.after(async () => {
  await stub.close();
  for (const root of made) await removeWorkspace(root);
});

test("the sample's playbook is the SKILL.md the lesson page prints", async () => {
  const shipped = await fs.readFile(path.join(PKG_ROOT, "skills", "security-audit", "SKILL.md"), "utf8");
  assert.equal(shipped, LESSON_SKILL);
});

let boot;
let bootRouter;

test("steps 2-3: /skills and /context in the same session", async () => {
  bootRouter = llmRouter({ chatReplies: [{ role: "assistant", content: "ready" }], summaryReplies: [] });
  stub.setScript(bootRouter);
  boot = await runCli(ws, ["/skills", "/context", "hello", "/exit"]);
  stub.setScript(null);
  assert.equal(boot.code, 0);
  assert.deepEqual(blockAfter(boot.lines, "Available skills"), [
    "Available skills (2):",
    "  - migration-check: Review PostgreSQL 16 schema migrations for safe indexes & locks.",
    "  - security-audit: Audit Node.js code for secret leaks, SQL risks & path escapes.",
  ]);
});

test("the catalog section is in the prompt, the numbered steps are not", () => {
  const prompt = bootRouter.seen.chat[0].messages[0].content;
  assert.ok(boot.out.includes("## Available Skills (Catalog Only)"), "/context prints the section");
  assert.ok(prompt.includes("- security-audit: Audit Node.js code"));
  for (const step of ["1. Check file path helpers", "2. Flag hardcoded API keys", "3. Verify SQL queries"]) {
    assert.ok(!boot.out.includes(step), `the menu leaked a playbook step: ${step}`);
  }
});

test("PIN: the lesson's 1,170-character prompt is a path-length snapshot, not a constant", () => {
  const printed = Number(boot.out.match(/System context \((\d+) chars\)/)[1]);
  const prompt = bootRouter.seen.chat[0].messages[0].content;
  assert.equal(printed, prompt.length, "the CLI prints the true length of what it sends");
  assert.notEqual(printed, 1170, "this workspace lives in a deeper folder than the author's");
});

let general;

test("step 4: the general question is answered straight from the catalog", async () => {
  const router = llmRouter({ chatReplies: [{ role: "assistant", content: DB_ANSWER }], summaryReplies: [] });
  stub.setScript(router);
  general = await runCli(ws, [DB_QUESTION, "/exit"]);
  stub.setScript(null);
  assert.equal(general.code, 0);
  assert.ok(!general.out.includes("  [Tool]"), "load_skill stays dormant");
  assert.ok(general.lines.includes(`Agent > ${DB_ANSWER}`), JSON.stringify(general.lines));
  assert.equal(router.seen.chat.length, 1);
  assert.equal(router.seen.chat[0].messages.length, 2);
});

const LOAD = toolCallMessage("load_skill", { name: "security-audit" }, "call_load");
const READ = toolCallMessage("read_file", { path: "src/tools.js" }, "call_read");

let audit;
let auditRouter;

test("step 5: the specialized task loads the playbook before touching files", async () => {
  auditRouter = llmRouter({
    chatReplies: [LOAD, READ, { role: "assistant", content: AUDIT_ANSWER }],
    summaryReplies: [{ role: "assistant", content: "- audited src/tools.js against the checklist" }],
  });
  stub.setScript(auditRouter);
  audit = await runCli(ws, [AUDIT_QUESTION, "/exit"]);
  stub.setScript(null);
  assert.equal(audit.code, 0);
  const toolLines = audit.lines.filter((l) => l.startsWith("  [Tool] "));
  assert.deepEqual(toolLines, [
    '  [Tool] load_skill({"name":"security-audit"})',
    '  [Tool] read_file({"path":"src/tools.js"})',
  ]);
  assert.ok(audit.lines.includes(`Agent > ${AUDIT_ANSWER}`), JSON.stringify(audit.lines));
});

test("the checklist the model audited against came off disk", () => {
  const playbook = JSON.parse(auditRouter.seen.chat[1].messages.find((m) => m.role === "tool").content);
  assert.equal(playbook.name, "security-audit");
  assert.match(playbook.instructions, /^# Security Audit Workflow/);
  assert.ok(playbook.instructions.includes("missing `..` guards"));
  const source = auditRouter.seen.chat[2].messages.filter((m) => m.role === "tool").at(-1);
  assert.equal(source.content.split("\n")[0], "// src/tools.js", "read_file ran after the load");
});

test("PIN: the terminal shows only \"{\" for the loaded playbook, so the steps scroll by unseen", () => {
  const results = audit.lines.filter((l) => l.startsWith("  [Result] "));
  assert.equal(results[0], "  [Result] {", "JSON.stringify(.., null, 2) starts with a brace");
  assert.equal(results[1], "  [Result] // src/tools.js");
});

test("the audit turn ends with the playbook still only in the transcript, not the prompt", () => {
  const last = auditRouter.seen.chat.at(-1).messages;
  assert.ok(!last[0].content.includes("# Security Audit Workflow"), "messages[0] stays a menu");
  assert.ok(last.some((m) => m.role === "tool" && m.content.includes("# Security Audit Workflow")));
  assert.ok(audit.out.includes("Agent > "), "and the session closed cleanly");
});
