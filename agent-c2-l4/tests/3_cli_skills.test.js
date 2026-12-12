// tests/3_cli_skills.test.js  (Layer 3 — lesson 2.4 delta: src/cli.js banner + /skills)
// The real src/cli.js runs as a child process against the stub provider, so the catalog
// the lesson claims is checked both as terminal output and as the bytes the provider
// actually received.
import test from "node:test";
import assert from "node:assert/strict";
import { makeWorkspace, removeWorkspace } from "./helpers/workspace.js";
import { makeCliRunner, blockAfter } from "./helpers/cli.js";
import { startStubLLM, llmRouter, toolCallMessage } from "./helpers/stub_llm.js";

const stub = await startStubLLM();
const runCli = makeCliRunner(stub);
const made = [];

test.after(async () => {
  await stub.close();
  for (const root of made) await removeWorkspace(root);
});

async function runSession(inputs, { chat = [], summary = [], skills } = {}) {
  const ws = await makeWorkspace(skills === undefined ? {} : { skills });
  made.push(ws.root);
  const router = llmRouter({ chatReplies: chat, summaryReplies: summary });
  stub.setScript(router);
  const result = await runCli(ws, inputs);
  stub.setScript(null);
  return { ...result, router, ws };
}

const MIGRATION = "- migration-check: Review PostgreSQL 16 schema migrations for safe indexes & locks.";
const AUDIT = "- security-audit: Audit Node.js code for secret leaks, SQL risks & path escapes.";

test("the banner counts the discovered playbooks", async () => {
  const { lines, code } = await runSession(["/exit"]);
  assert.equal(code, 0);
  assert.equal(lines[0], "Skill-Ready Agent. Rules: AGENTS.md | Skills: 2 | Memories: 0.");
  assert.equal(
    lines[1],
    "Commands: /skills, /context, /memories, /history, /compact, /clear, /exit"
  );
});

test("a folder with no skills/ boots anyway and says so on /skills", async () => {
  const { lines } = await runSession(["/skills", "/exit"], { skills: null });
  assert.equal(lines[0], "Skill-Ready Agent. Rules: AGENTS.md | Skills: 0 | Memories: 0.");
  assert.ok(lines.includes("No skills found in skills/*/SKILL.md."), JSON.stringify(lines));
});

test("/skills prints the catalog, sorted, with one indented line each", async () => {
  const { lines } = await runSession(["/skills", "/exit"]);
  assert.deepEqual(blockAfter(lines, "Available skills"), [
    "Available skills (2):",
    `  ${MIGRATION}`,
    `  ${AUDIT}`,
  ]);
});

test("the provider receives the same two menu lines the terminal printed", async () => {
  const { router } = await runSession(["hello", "/exit"], { chat: [{ role: "assistant", content: "hi" }] });
  const prompt = router.seen.chat[0].messages[0].content;
  assert.ok(prompt.includes(`## Available Skills (Catalog Only)\n${MIGRATION}\n${AUDIT}`));
  assert.ok(!prompt.includes("CREATE INDEX CONCURRENTLY"), "steps stay on disk until asked for");
  assert.ok(prompt.includes("call load_skill(name) first"));
});

test("load_skill is offered to the model alongside the file tools", async () => {
  const { router } = await runSession(["hello", "/exit"], { chat: [{ role: "assistant", content: "hi" }] });
  assert.deepEqual(
    router.seen.chat[0].tools.map((t) => t.function.name),
    ["list_dir", "read_file", "get_local_time", "save_memory", "recall_memories", "load_skill"]
  );
});

test("a general question is answered from the catalog with zero tool calls", async () => {
  const { lines, router } = await runSession(
    ["Which database does our project use?", "/exit"],
    { chat: [{ role: "assistant", content: "PostgreSQL 16 only, with parameterized SQL queries." }] }
  );
  assert.equal(router.seen.chat.length, 1);
  assert.ok(!lines.some((l) => l.startsWith("  [Tool]")), JSON.stringify(lines));
});

test("a matching task loads the playbook before doing anything else", async () => {
  const load = toolCallMessage("load_skill", { name: "security-audit" }, "call_load");
  const read = toolCallMessage("read_file", { path: "src/tools.js" }, "call_read");
  const { lines, router } = await runSession(
    ["Run a security audit on src/tools.js and check path handling.", "/exit"],
    {
      chat: [
        load,
        read,
        { role: "assistant", content: "Findings: path guards look fine; severity low." },
      ],
    }
  );
  assert.equal(lines.filter((l) => l.startsWith("  [Tool] "))[0], '  [Tool] load_skill({"name":"security-audit"})');
  const toolMsg = router.seen.chat[1].messages.find((m) => m.role === "tool");
  assert.equal(JSON.parse(toolMsg.content).found, true);
  assert.match(JSON.parse(toolMsg.content).instructions, /^# Security Audit Workflow/);
  assert.ok(lines.includes("Agent > Findings: path guards look fine; severity low."));
});

test("the loaded playbook travels with the conversation into later requests", async () => {
  const load = toolCallMessage("load_skill", { name: "migration-check" }, "call_load");
  const { router } = await runSession(
    ["Review my migration for lock risks.", "and the rollback step?", "/exit"],
    {
      chat: [
        load,
        { role: "assistant", content: "Use CREATE INDEX CONCURRENTLY." },
        { role: "assistant", content: "Every UP needs a DOWN." },
      ],
    }
  );
  const last = router.seen.chat.at(-1).messages;
  const tool = last.find((m) => m.role === "tool");
  assert.ok(JSON.parse(tool.content).instructions.includes("clean `DOWN` rollback path"));
  assert.equal(last[0].role, "system", "the catalog is still just the menu");
  assert.ok(!last[0].content.includes("CREATE INDEX CONCURRENTLY"));
});

test("PIN: /context's character count tracks the machine's path, not the lesson's 1,170", async () => {
  const { out, router } = await runSession(["/context", "hello", "/exit"], { chat: [{ role: "assistant", content: "hi" }] });
  const printed = Number(out.match(/System context \((\d+) chars\)/)[1]);
  const sent = router.seen.chat[0].messages[0].content.length;
  assert.equal(printed, sent, "the count is honest about what was sent");
  assert.ok(printed > 1170, `a deep temp workspace path inflates it: ${printed}`);
});

test("an unknown skill the model asks for comes back as data, not a crash", async () => {
  const load = toolCallMessage("load_skill", { name: "release-checklist" }, "call_load");
  const { lines, router } = await runSession(["follow the release checklist", "/exit"], {
    chat: [load, { role: "assistant", content: "That playbook is not installed here." }],
  });
  const toolMsg = router.seen.chat[1].messages.find((m) => m.role === "tool");
  assert.deepEqual(JSON.parse(toolMsg.content), {
    found: false,
    error: 'Skill "release-checklist" not found.',
    available: ["migration-check", "security-audit"],
  });
  assert.ok(lines.includes("Agent > That playbook is not installed here."));
});
