// tests/1_context_loader.test.js  (Layer 1 + 2 — lesson 2.3 delta: src/context.js)
// The 71 new lines assemble the opening prompt from real files, so these run against the
// real filesystem. memory.js (used through readMemories) snapshots process.cwd() at
// module load, hence the chdir before the imports.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { makeWorkspace, removeWorkspace, writeMemories, RULES_MARKER, PKG_ROOT } from "./helpers/workspace.js";

const ws = await makeWorkspace();
process.chdir(ws.root);

const { loadWorkspaceRules, getRuntimeContext, formatSavedMemories, buildSystemPrompt } =
  await import(pathToFileURL(path.join(PKG_ROOT, "src", "context.js")).href);

const bareWs = await makeWorkspace({ agentsMd: null });
const made = [ws, bareWs];

test.after(async () => {
  process.chdir(PKG_ROOT);
  for (const w of made) await removeWorkspace(w.root);
});

test("a missing AGENTS.md is a clean miss, not an error", async () => {
  assert.deepEqual(await loadWorkspaceRules(bareWs.root), { found: false, content: "" });
});

test("the shipped rules load verbatim, with surrounding whitespace trimmed", async () => {
  const rules = await loadWorkspaceRules(ws.root);
  const shipped = (await fs.readFile(path.join(PKG_ROOT, "AGENTS.md"), "utf8")).trim();
  assert.equal(rules.found, true);
  assert.equal(rules.content, shipped);
  assert.match(rules.content, /^# PulseMetrics Engineering Rules/);
  assert.match(rules.content, /Never suggest Express/);
});

test("PIN: a whitespace-only rules file counts as missing", async () => {
  await ws.writeAgentsMd("   \n\t\n  \n");
  assert.deepEqual(await loadWorkspaceRules(ws.root), { found: false, content: "" });
});

test("PIN: the cap is exactly 4000 characters, and the boundary does not truncate", async () => {
  const exact = "x".repeat(3990) + " tail end!";
  assert.equal(exact.length, 4000);
  await ws.writeAgentsMd(exact);
  assert.equal((await loadWorkspaceRules(ws.root)).content, exact);

  await ws.writeAgentsMd(exact + "OVERFLOW");
  const capped = await loadWorkspaceRules(ws.root);
  assert.equal(capped.content, exact + "\n\n" + RULES_MARKER);
});

test("truncation keeps the head of the guide and drops the tail", async () => {
  const long = Array.from({ length: 300 }, (_, i) => `Rule ${i}: keep the build green.`).join("\n");
  assert.ok(long.length > 4000, "the fixture must be long enough to cut");
  await ws.writeAgentsMd(long);
  const { content } = await loadWorkspaceRules(ws.root);
  assert.ok(content.startsWith(long.slice(0, 80)));
  assert.ok(!content.includes("Rule 299"), "the tail must be cut");
  assert.ok(content.includes("Rule 0"));
});

test("PIN: only ENOENT falls back, so an unreadable AGENTS.md still throws", async () => {
  const dir = path.join(bareWs.root, "AGENTS.md");
  await fs.mkdir(dir, { recursive: true });
  await assert.rejects(
    () => loadWorkspaceRules(bareWs.root),
    (err) => err.code !== "ENOENT" && err.code !== undefined,
    "a directory in place of the file must not be mistaken for a missing guide"
  );
  await fs.rm(dir, { recursive: true, force: true });
});

test("rootDir is honored, so the loader is not welded to the launch folder", async () => {
  const nested = path.join(ws.root, "sub-project");
  await ws.write(path.join("sub-project", "AGENTS.md"), "# Other Project\n- Use Bun.\n");
  const rules = await loadWorkspaceRules(nested);
  assert.match(rules.content, /Use Bun/);
  assert.ok(!(await loadWorkspaceRules(ws.root)).content.includes("Use Bun"));
});

test("getRuntimeContext prints four labelled lines", () => {
  const lines = getRuntimeContext("/custom/dir").split("\n");
  assert.deepEqual(
    lines.map((l) => l.split(":")[0]),
    ["- Working Dir", "- Platform", "- Node.js", "- Date"]
  );
  assert.equal(lines[0], "- Working Dir: /custom/dir", "the rootDir argument is echoed verbatim");
});

test("the runtime lines describe the machine that is actually running", () => {
  const text = getRuntimeContext(ws.root);
  assert.ok(text.includes(`- Platform: ${os.platform()} (${os.arch()})`), text);
  assert.ok(text.includes(`- Node.js: ${process.version}`), text);
  assert.ok(text.includes(`- Date: ${new Date().toISOString().slice(0, 10)}`), text);
});

test("an empty memory store gets a placeholder instead of a blank section", () => {
  assert.equal(formatSavedMemories([]), "(No saved memories yet)");
});

test("saved memories become readable bullets in stored order", () => {
  const text = formatSavedMemories([
    { key: "database_engine", value: "PostgreSQL 16", category: "project" },
    { key: "test_runner", value: "Vitest", category: "project" },
  ]);
  assert.equal(text, "- [project] database_engine: PostgreSQL 16\n- [project] test_runner: Vitest");
});

test("PIN: a memory missing a category renders as [undefined]", () => {
  assert.equal(formatSavedMemories([{ key: "lint", value: "eslint" }]), "- [undefined] lint: eslint");
});

test("the prompt is one system message carrying three titled sections in order", async () => {
  const msg = await buildSystemPrompt(ws.root);
  assert.equal(msg.role, "system");
  const runtime = msg.content.indexOf("## Runtime Environment");
  const rules = msg.content.indexOf("## Workspace Rules (AGENTS.md)");
  const memories = msg.content.indexOf("## Saved Project Memories (.agent/memory.json)");
  assert.ok(runtime > -1 && rules > runtime && memories > rules, `order: ${runtime}, ${rules}, ${memories}`);
  assert.match(
    msg.content,
    /Workspace rules and saved memories below are already loaded in context\./
  );
  assert.match(msg.content, /Call save_memory on new facts\./);
});

test("the rules section names the runtime directory it was built for", async () => {
  const msg = await buildSystemPrompt(bareWs.root);
  assert.ok(msg.content.includes(`- Working Dir: ${bareWs.root}`), msg.content.slice(0, 220));
  assert.ok(msg.content.includes("(No AGENTS.md found in workspace root)"));
});

test("saved memories are preloaded into the prompt instead of waiting for a tool", async () => {
  const shipped = await fs.readFile(path.join(PKG_ROOT, "AGENTS.md"), "utf8");
  await ws.writeAgentsMd(shipped);
  await writeMemories(ws, [
    { key: "staging_health_port", value: "8443", category: "project", updatedAt: "2026-01-01T00:00:00.000Z" },
  ]);
  const msg = await buildSystemPrompt(ws.root);
  assert.ok(msg.content.includes("- [project] staging_health_port: 8443"), msg.content.slice(-260));
  assert.ok(msg.content.includes("Never suggest Express"), "the guide and the facts share one prompt");
});

test("PIN: an oversized guide is capped inside the assembled prompt too", async () => {
  await ws.writeAgentsMd("h".repeat(2000) + "\nMIDDLE-MARKER\n" + "t".repeat(3000) + "\nTAIL-MARKER\n");
  const msg = await buildSystemPrompt(ws.root);
  assert.ok(msg.content.includes(RULES_MARKER), "the prompt must show that the guide was cut");
  assert.ok(msg.content.includes("MIDDLE-MARKER"), "the cut falls after the middle of the guide");
  assert.ok(!msg.content.includes("TAIL-MARKER"), "the overflow must not reach the model");
});
