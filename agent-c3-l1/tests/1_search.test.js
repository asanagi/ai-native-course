// tests/1_search.test.js — Layer 1: lesson 3.1's delta, search_files.
// Everything the lesson page claims about the tool is pinned here: docs/ jailing,
// dotfile and extension filtering, case-insensitive exact matching, the
// rel:line: snippet label, the result cap maths, and the zero-stale-index promise
// that comes from walking the live tree on every call.
import test, { before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import { makeWorkspace, removeWorkspace } from "./helpers/workspace.js";

const LABEL = /^docs\/[^\n]+:\d+: /;

let ws;
let prevCwd;
let T;

before(async () => {
  prevCwd = process.cwd();
  ws = await makeWorkspace();
  // tools.js snapshots WORKSPACE = process.cwd() at module load.
  process.chdir(ws.root);
  T = await import("../src/tools.js");
});

after(async () => {
  process.chdir(prevCwd);
  await removeWorkspace(ws.root);
});

const search = (args) => T.executeTool("search_files", JSON.stringify(args));
const hits = (out) => out.split("\n").filter(Boolean);

test("finds an exact identifier and labels it file:line: snippet", async () => {
  const out = await search({ query: "CLAUSE-REF-30" });
  const lines = hits(out);
  assert.ok(lines.length > 0, out);
  assert.ok(
    lines.includes("docs/billing-policy.md:3: ## `CLAUSE-REF-30`"),
    `expected the heading hit, got:\n${out}`
  );
  for (const line of lines) assert.match(line, LABEL, `bad label: ${line}`);
});

test("is case-insensitive without losing the original snippet", async () => {
  const upper = (await search({ query: "SKU-ENT-99" })).split("\n").sort();
  const lower = (await search({ query: "sku-ent-99" })).split("\n").sort();
  const mixed = (await search({ query: "SkU-EnT-99" })).split("\n").sort();
  assert.deepEqual(lower, upper);
  assert.deepEqual(mixed, upper);
  assert.ok(upper.includes("docs/plans.md:8: ## Enterprise Plan (`SKU-ENT-99`)"));
});

test("matches a multi-word phrase with punctuation, not just tokens", async () => {
  const out = await search({ query: "99.95% monthly uptime" });
  assert.match(out, /^docs\/sla-terms\.md:6: /m);
  assert.match(
    await search({ query: "99.95 monthly uptime" }),
    /^\(no matches/,
    "a dropped % breaks the substring match, which is the point of exact search"
  );
});

test("reports forward slashes regardless of the host separator", async () => {
  const out = await search({ query: "DEEP-NEST-77" });
  assert.ok(!out.includes("\\"), `host separators leaked into the label: ${out}`);
  assert.match(out, /^docs\/nested\/deep-notes\.md:2: /m);
});

test("recurses into docs/ subfolders and keeps the workspace-relative path", async () => {
  const scoped = hits(await search({ query: "DEEP-NEST-77", path: "nested" }));
  assert.equal(scoped.length, 1);
  assert.match(scoped[0], /^docs\/nested\/deep-notes\.md:2: /);
});

test("skips hidden dotfiles while walking docs/", async () => {
  assert.equal(
    await search({ query: "HIDDEN-DOT-01" }),
    '(no matches for "HIDDEN-DOT-01")',
    "dotfiles must never surface"
  );
});

test("indexes only DOC_EXTS: .md, .txt and .json", async () => {
  assert.equal(await search({ query: "CSVONLY-31" }), '(no matches for "CSVONLY-31")');
  const json = await search({ query: "JSONDOC-41" });
  assert.match(json, /^docs\/notes\.json:2: .*JSONDOC-41.*$/m);
});

test("stays jailed in docs/: a marker outside it is invisible", async () => {
  const rootMarker = await fs.readFile(ws.doc("..", "AGENTS.md"), "utf8");
  assert.ok(rootMarker.includes("ROOTONLY-55"), "fixture precondition");
  assert.equal(await search({ query: "ROOTONLY-55" }), '(no matches for "ROOTONLY-55")');
});

test("refuses a relative escape out of docs/", async () => {
  assert.equal(
    await search({ query: "package", path: ".." }),
    'Tool Error (search_files): Access denied: ".." escapes docs directory.'
  );
  assert.equal(
    await search({ query: "package", path: "../src" }),
    'Tool Error (search_files): Access denied: "../src" escapes docs directory.'
  );
});

test("refuses an absolute path outside docs/", async () => {
  const out = await search({ query: "hosts", path: process.env.SystemRoot || "C:\\Windows" });
  assert.match(out, /^Tool Error \(search_files\): Access denied: ".*" escapes docs directory\.$/);
});

test("rejects an empty query instead of dumping every line", async () => {
  const expected = "Tool Error (search_files): search_files requires a non-empty query.";
  assert.equal(await search({ query: "" }), expected);
  assert.equal(await search({ query: "   " }), expected);
  assert.equal(await search({}), expected);
});

test("caps matching lines and clamps the caller's maxResults", async () => {
  const count = async (maxResults) => hits(await search({ query: "BULK-7", maxResults })).length;
  assert.equal(await count(undefined), 20, "documented default");
  assert.equal(await count(5), 5, "explicit cap honored");
  assert.equal(await count(999), 50, "cap is clamped to 50");
  assert.equal(await count(-3), 1, "negative caps to 1");
  assert.equal(await count(0), 20, "PIN: 0 is falsy, so it falls back to the default 20");
  assert.equal(await count("abc"), 20, "PIN: an unparsable number also falls back to 20");
  assert.equal(await count("7"), 7, "a numeric string from the model still works");
});

test("truncates an oversized matching line at 140 characters", async () => {
  const line = hits(await search({ query: "LONG-99" }))[0];
  const snippet = line.replace(/^docs\/long-line\.md:1: /, "");
  assert.equal(snippet.length, 140, `snippet was ${snippet.length} chars: ${snippet}`);
  assert.ok(snippet.startsWith("LONG-99 xxx"), snippet.slice(0, 20));
});

test("answers a miss with the caller's original casing", async () => {
  assert.equal(
    await search({ query: "NoPe-XyZ-123" }),
    '(no matches for "NoPe-XyZ-123")',
    "the needle is lowercased internally, never in the reply"
  );
});

test("sees an edit the moment it lands — there is no index to refresh", async () => {
  await ws.writeDoc("fresh.md", "FRESH-13 is here now.\n");
  assert.match(await search({ query: "FRESH-13" }), /^docs\/fresh\.md:1: /m);

  await ws.writeDoc("fresh.md", "FRESH-14 replaced it.\n");
  assert.equal(await search({ query: "FRESH-13" }), '(no matches for "FRESH-13")');
  assert.match(await search({ query: "FRESH-14" }), /^docs\/fresh\.md:1: /m);
});

test("advertises search_files with query required", () => {
  const def = T.TOOL_DEFINITIONS.find((d) => d.function.name === "search_files");
  assert.ok(def, "search_files must be offered to the model");
  assert.deepEqual(def.function.parameters.required, ["query"]);
  assert.deepEqual(Object.keys(def.function.parameters.properties).sort(), [
    "maxResults",
    "path",
    "query",
  ]);
  assert.match(def.function.description, /docs\//);
});

test("every advertised tool has a real handler", async () => {
  for (const def of T.TOOL_DEFINITIONS) {
    const out = await T.executeTool(def.function.name, "{}");
    assert.ok(
      !out.startsWith("Tool Error: Unknown tool"),
      `${def.function.name} is advertised but not handled`
    );
  }
});

test("the system prompt carries the lesson's tool-selection directive", async () => {
  const { buildSystemPrompt } = await import("../src/context.js");
  const prompt = await buildSystemPrompt();
  assert.equal(prompt.role, "system");
  assert.ok(
    prompt.content.includes(
      "Use search_files for exact clause IDs, SKUs, form codes, or strings inside docs/."
    ),
    "step 3 of the lesson is the directive that makes the model reach for the tool"
  );
  assert.ok(prompt.content.includes("# Test Workspace"), "AGENTS.md is inlined");
  assert.ok(prompt.content.includes("- migration-check:"), "skill catalog is names-only");
  assert.ok(!prompt.content.includes("(No skills found"), "the shipped catalog must be visible");
});
