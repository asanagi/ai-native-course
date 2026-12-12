// tests/2_context_tools_skills.test.js  (Layer 2 — lesson 2.4 delta in context.js + tools.js)
// context.js gains 6 lines (catalog section + one instruction) and tools.js gains 19
// (the load_skill schema and handler). src/tools.js captures process.cwd() at module
// load for its path guards, so the workspace exists before the import.
import test from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { makeWorkspace, removeWorkspace, PKG_ROOT, SKILL_CATALOG_PLACEHOLDER, SKILL_TRUNC_MARKER } from "./helpers/workspace.js";

const ws = await makeWorkspace({});
process.chdir(ws.root);

const { buildSystemPrompt } = await import(pathToFileURL(path.join(PKG_ROOT, "src", "context.js")).href);
const { TOOL_DEFINITIONS, executeTool } = await import(pathToFileURL(path.join(PKG_ROOT, "src", "tools.js")).href);
const { loadSkill, listSkills } = await import(pathToFileURL(path.join(PKG_ROOT, "src", "skills.js")).href);

const made = [ws.root];
const fresh = async (opts) => {
  const w = await makeWorkspace(opts);
  made.push(w.root);
  return w;
};

const SKILLS_HEAD = "## Available Skills (Catalog Only)";

test.after(async () => {
  process.chdir(PKG_ROOT);
  for (const root of made) await removeWorkspace(root);
});

test("the prompt gains exactly one instruction about skills", async () => {
  const msg = await buildSystemPrompt(ws.root);
  assert.ok(msg.content.includes("When a task matches a skill below, call load_skill(name) first."));
  assert.ok(msg.content.includes("Workspace rules and saved memories below are already loaded in context."));
});

test("the catalog is a fourth section, appended after the memories", async () => {
  const { content } = await buildSystemPrompt(ws.root);
  const memories = content.indexOf("## Saved Project Memories (.agent/memory.json)");
  const skills = content.indexOf(SKILLS_HEAD);
  assert.ok(memories > -1 && skills > memories, `memories ${memories}, skills ${skills}`);
  assert.ok(content.trimEnd().endsWith("- security-audit: Audit Node.js code for secret leaks, SQL risks & path escapes."),
    "the catalog is the last thing the model reads");
});

test("only the one-line menu is injected, never the numbered steps", async () => {
  const { content } = await buildSystemPrompt(ws.root);
  assert.ok(content.includes("- migration-check: Review PostgreSQL 16 schema migrations for safe indexes & locks."));
  for (const step of [
    "Check file path helpers for directory traversal",
    "Confirm `CREATE INDEX CONCURRENTLY`",
    "Report exact file paths, findings, and severity",
  ]) {
    assert.ok(!content.includes(step), `playbook step leaked into messages[0]: ${step}`);
  }
});

test("a workspace with no skills/ still gets a titled, readable section", async () => {
  const bare = await fresh({ skills: null });
  const { content } = await buildSystemPrompt(bare.root);
  assert.ok(content.includes(`${SKILLS_HEAD}\n${SKILL_CATALOG_PLACEHOLDER}`), content.slice(-160));
});

test("the catalog follows rootDir, unlike the cwd-pinned memory store", async () => {
  const nested = await fresh({ skills: { "other-skill": "---\nname: other-skill\n---\nbody" } });
  const { content } = await buildSystemPrompt(nested.root);
  assert.ok(content.includes("- other-skill:"), "listSkills receives the rootDir argument");
  assert.ok(!content.includes("- security-audit:"), "so the launch folder's playbooks are not listed");
  assert.equal((await loadSkill("other-skill", nested.root)).found, true);
});

test("progressive disclosure in numbers: a huge playbook costs one catalog line", async () => {
  const before = (await buildSystemPrompt(ws.root)).content.length;
  const huge = Array.from({ length: 200 }, (_, i) => `Step ${i}: double-check everything.`).join("\n");
  await ws.writeSkill("release-checklist", `---\nname: release-checklist\ndescription: Pre-release smoke checklist.\n---\n\n${huge}`);
  const after = (await buildSystemPrompt(ws.root)).content;
  assert.ok(after.includes("- release-checklist: Pre-release smoke checklist."));
  assert.ok(!after.includes("Step 199"), "the steps stay on disk");
  const growth = after.length - before;
  assert.ok(growth < 120, `adding a ${huge.length}-char guide grew the prompt by ${growth} chars`);
  const loaded = (await loadSkill("release-checklist", ws.root)).instructions;
  assert.ok(loaded.startsWith("Step 0:"), loaded.slice(0, 40));
  assert.ok(!loaded.includes("Step 199"), "the tail of the guide never reaches the model");
  assert.ok(loaded.endsWith(SKILL_TRUNC_MARKER) && loaded.length < 6000 + 20, `cut at ${loaded.length} chars`);
});

test("load_skill is advertised to the model as the last tool", () => {
  assert.deepEqual(
    TOOL_DEFINITIONS.map((t) => t.function.name),
    ["list_dir", "read_file", "get_local_time", "save_memory", "recall_memories", "load_skill"]
  );
  const def = TOOL_DEFINITIONS.at(-1).function;
  assert.equal(def.parameters.required.join(), "name");
  assert.match(def.description, /Load the full step-by-step instructions of a skill by name\./);
});

test("the tool returns pretty-printed instructions the model can read", async () => {
  const raw = await executeTool("load_skill", '{"name":"security-audit"}');
  assert.ok(raw.startsWith('{\n  "found": true,\n  "name": "security-audit",\n  "instructions": "'), raw.slice(0, 90));
  const parsed = JSON.parse(raw);
  assert.match(parsed.instructions, /^# Security Audit Workflow/);
  assert.equal((await listSkills(ws.root)).length, 3);
});

test("an unknown name answers with the menu instead of an exception", async () => {
  const parsed = JSON.parse(await executeTool("load_skill", '{"name":"nope"}'));
  assert.deepEqual(parsed, { found: false, error: 'Skill "nope" not found.', available: ["migration-check", "release-checklist", "security-audit"] });
});

test("PIN: a call with no arguments searches for the empty name", async () => {
  const parsed = JSON.parse(await executeTool("load_skill", "{}"));
  assert.equal(parsed.found, false);
  assert.equal(parsed.error, 'Skill "undefined" not found.');
});

test("a bad JSON payload is a Tool Error string, like every other tool", async () => {
  assert.match(await executeTool("load_skill", "{name: broken"), /^Tool Error \(load_skill\): /);
});

test("the arguments object form works too, since executeTool normalizes it", async () => {
  const parsed = JSON.parse(await executeTool("load_skill", { name: "migration-check" }));
  assert.match(parsed.instructions, /^# PostgreSQL 16 Migration Check/);
});

test("skills added mid-session resolve on the very next call", async () => {
  assert.equal(JSON.parse(await executeTool("load_skill", '{"name":"deploy"}')).found, false);
  await ws.writeSkill("deploy", "---\nname: deploy\ndescription: Ship it.\n---\n1. tag, 2. push");
  const parsed = JSON.parse(await executeTool("load_skill", '{"name":"deploy"}'));
  assert.equal(parsed.found, true);
  assert.equal(parsed.instructions, "1. tag, 2. push");
});
