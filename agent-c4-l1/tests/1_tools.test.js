// tests/1_tools.test.js — Layer 1: the lesson 4.1 tool contract.
// Pure and deterministic: no LLM, no network. This is the layer that pins what
// "safe file mutation" actually means in src/tools.js — workspace sandboxing,
// the exactly-once patch rule, output caps, and the fail-closed policy default.
import test, { before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";
import { makeWorkspace, removeWorkspace } from "./helpers/workspace.js";

let ws;
let T; // src/tools.js, imported after chdir so WORKSPACE binds to the fixture
let prevCwd;

before(async () => {
  prevCwd = process.cwd();
  ws = await makeWorkspace();
  process.chdir(ws.root);
  T = await import("../src/tools.js");
});

after(async () => {
  process.chdir(prevCwd);
  await removeWorkspace(ws.root);
});

test("write_file creates missing parent directories and reports the exact byte count", async () => {
  const out = await T.executeTool("write_file", { path: "notes/deep/plan.md", content: "# Plan\nhello" });
  const written = await fs.readFile(path.join(ws.root, "notes", "deep", "plan.md"), "utf8");
  assert.equal(written, "# Plan\nhello");
  assert.equal(out, `Wrote ${Buffer.byteLength("# Plan\nhello", "utf8")} bytes to notes/deep/plan.md`);
});

test("write_file refuses to escape the workspace instead of touching the parent repo", async () => {
  const out = await T.executeTool("write_file", { path: "../escaped.txt", content: "nope" });
  assert.match(out, /^Tool Error \(write_file\): Access denied: "\.\.\/escaped\.txt" escapes workspace\.$/);
  await assert.rejects(() => fs.access(path.join(ws.root, "..", "escaped.txt")), { code: "ENOENT" });
});

test("write_file rejects a blank path rather than writing the workspace root", async () => {
  const out = await T.executeTool("write_file", { path: "  ", content: "x" });
  assert.equal(out, "Tool Error (write_file): write_file requires a non-empty path.");
});

test("patch_file replaces a unique anchor and leaves the rest of the file intact", async () => {
  const out = await T.executeTool("patch_file", {
    path: "config.json",
    oldText: '"language": "en"',
    newText: '"language": "ja"',
  });
  assert.equal(out, "Patched config.json successfully.");
  const after = await fs.readFile(ws.config, "utf8");
  assert.match(after, /"language": "ja"/);
  assert.match(after, /"theme": "dark"/, "an unrelated line must survive a targeted patch");
});

test("patch_file refuses an ambiguous anchor and reports how many times it matched", async () => {
  const before = await fs.readFile(ws.config, "utf8");
  const out = await T.executeTool("patch_file", { path: "config.json", oldText: "dark", newText: "light" });
  assert.equal(out, 'Tool Error (patch_file): oldText matched 2 times in config.json; provide more context.');
  assert.equal(await fs.readFile(ws.config, "utf8"), before, "a rejected patch must not partially write");
});

test("patch_file reports a missing anchor distinctly from an empty one", async () => {
  assert.equal(
    await T.executeTool("patch_file", { path: "config.json", oldText: "nope", newText: "x" }),
    "Tool Error (patch_file): oldText not found in config.json."
  );
  assert.equal(
    await T.executeTool("patch_file", { path: "config.json", oldText: "", newText: "x" }),
    "Tool Error (patch_file): patch_file requires non-empty oldText."
  );
});

test("patch_file cannot be used to write outside the workspace", async () => {
  const out = await T.executeTool("patch_file", { path: "../../etc/passwd", oldText: "a", newText: "b" });
  assert.match(out, /Access denied: .* escapes workspace\./);
});

test("read_file caps oversized output instead of flooding the context window", async () => {
  const big = "line of text\n".repeat(800); // ~9600 chars
  await T.executeTool("write_file", { path: "big.txt", content: big });
  const out = await T.executeTool("read_file", { path: "big.txt" });
  assert.ok(out.endsWith("\n...(truncated)"), "truncated output must be visibly marked");
  assert.ok(out.length <= 8000 + "\n...(truncated)".length + 1);
});

test("search_files is case-insensitive, scoped to docs/, and labels hits rel:line:", async () => {
  const out = await T.executeTool("search_files", { query: "PRO PLAN COSTS" });
  assert.match(out, /^docs\/pricing\.md:2: Pro plan costs 29 dollars monthly\.$/m);
  const miss = await T.executeTool("search_files", { query: "quantum widget" });
  assert.equal(miss, '(no matches for "quantum widget")');
});

test("search_files cannot climb out of docs/ with a relative escape", async () => {
  const out = await T.executeTool("search_files", { query: "dark", path: "../" });
  assert.match(out, /Access denied: "\.\.\/" escapes docs directory\./);
});

test("mutating tools are gated while every read stays free", () => {
  assert.deepEqual(T.getToolPolicy("write_file"), { readOnly: false, requiresApproval: true });
  assert.deepEqual(T.getToolPolicy("patch_file"), { readOnly: false, requiresApproval: true });
  for (const name of ["list_dir", "read_file", "search_files", "search_knowledge", "fetch_url", "recall_memories"]) {
    assert.equal(T.getToolPolicy(name).readOnly, true, `${name} must stay read-only`);
    assert.equal(T.getToolPolicy(name).requiresApproval, false, `${name} must not block on approval`);
  }
});

test("an unlisted tool fails closed, never open", () => {
  assert.deepEqual(T.getToolPolicy("rm_rf_everything"), { readOnly: false, requiresApproval: true });
});

test("every advertised tool definition has a policy and a real handler", async () => {
  const names = T.TOOL_DEFINITIONS.map((d) => d.function.name);
  assert.ok(names.length >= 10, "the lesson catalog should expose the full tool set");
  for (const name of names) {
    assert.ok(T.TOOL_POLICIES[name], `${name} is advertised but has no policy entry`);
    // A defined tool must never degrade to the unknown-tool string.
    const out = await T.executeTool(name, {});
    assert.ok(!out.startsWith("Tool Error: Unknown tool"), `${name} is advertised but not handled`);
  }
});

test("broken tool calls degrade to strings, so the agent loop can show them to the model", async () => {
  assert.equal(await T.executeTool("not_a_tool", "{}"), 'Tool Error: Unknown tool "not_a_tool"');
  assert.match(
    await T.executeTool("get_local_time", "this is not json"),
    /^Tool Error \(get_local_time\): /
  );
});

test("get_local_time answers with an ISO timestamp", async () => {
  const out = await T.executeTool("get_local_time", {});
  assert.match(out, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}/);
});
