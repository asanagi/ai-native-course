// tests/2_memory_tools.test.js  (Layer 2 — lesson 2.2 delta: the two new tools)
// src/tools.js is imported for real, so a save_memory call writes to the real
// .agent/memory.json inside the workspace and a recall_memories call reads it back.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { makeWorkspace, removeWorkspace, PKG_ROOT } from "./helpers/workspace.js";

const ws = await makeWorkspace();
process.chdir(ws.root);

const { TOOL_DEFINITIONS, executeTool } = await import(
  pathToFileURL(path.join(PKG_ROOT, "src", "tools.js")).href
);

test.beforeEach(async () => {
  await fs.rm(path.join(ws.root, ".agent"), { recursive: true, force: true });
});

test.after(async () => {
  process.chdir(PKG_ROOT);
  await removeWorkspace(ws.root);
});

const definition = (name) => TOOL_DEFINITIONS.find((t) => t.function.name === name);

test("the catalog grows by exactly the two memory tools", () => {
  assert.deepEqual(
    TOOL_DEFINITIONS.map((t) => t.function.name),
    ["list_dir", "read_file", "get_local_time", "save_memory", "recall_memories"]
  );
});

test("save_memory tells the model where the fact lands and what is required", () => {
  const def = definition("save_memory");
  assert.match(def.function.description, /\.agent\/memory\.json/);
  assert.deepEqual(def.function.parameters.required, ["key", "value"]);
  assert.deepEqual(Object.keys(def.function.parameters.properties), ["key", "value", "category"]);
  assert.match(def.function.parameters.properties.key.description, /snake_case/);
});

test("recall_memories makes the query optional on purpose", () => {
  const def = definition("recall_memories");
  assert.match(def.function.description, /\.agent\/memory\.json/);
  assert.deepEqual(def.function.parameters.required, []);
  assert.match(def.function.parameters.properties.query.description, /omit to list all/);
});

test("a save_memory call writes the store and answers with its receipt", async () => {
  const raw = await executeTool(
    "save_memory",
    '{"key":"database_engine","value":"PostgreSQL 16","category":"project"}'
  );
  const receipt = JSON.parse(raw);
  assert.equal(receipt.status, "saved");
  assert.equal(receipt.total, 1);
  assert.equal(receipt.entry.key, "database_engine");
  assert.deepEqual(JSON.parse(await fs.readFile(path.join(ws.root, ".agent", "memory.json"), "utf8")), [
    receipt.entry,
  ]);
});

test("PIN: executeTool parses arguments first, so an object payload works too", async () => {
  const receipt = JSON.parse(
    await executeTool("save_memory", { key: "test_runner", value: "Vitest" })
  );
  assert.equal(receipt.entry.key, "test_runner");
  assert.equal(receipt.entry.category, "fact");
});

test("PIN: a payload that drops the required key is stored, not refused", async () => {
  const receipt = JSON.parse(await executeTool("save_memory", '{"value":"no key"}'));
  assert.equal(receipt.status, "saved");
  assert.equal(receipt.entry.key, "undefined");
});

test("recall_memories with no query pretty-prints the whole store", async () => {
  await executeTool("save_memory", '{"key":"database_engine","value":"PostgreSQL 16"}');
  await executeTool("save_memory", '{"key":"test_runner","value":"Vitest"}');
  const out = await executeTool("recall_memories", "{}");
  assert.ok(out.startsWith("[\n  {\n"), `expected indented JSON: ${JSON.stringify(out.slice(0, 24))}`);
  assert.deepEqual(JSON.parse(out).map((m) => m.key), ["database_engine", "test_runner"]);
});

test("recall_memories narrows to the entries a keyword matches", async () => {
  await executeTool("save_memory", '{"key":"database_engine","value":"PostgreSQL 16"}');
  await executeTool("save_memory", '{"key":"test_runner","value":"Vitest"}');
  const out = await executeTool("recall_memories", '{"query":"which test runner?"}');
  const hits = JSON.parse(out);
  assert.deepEqual(hits.map((m) => m.key), ["test_runner"]);
  assert.equal(hits[0].value, "Vitest", "the fact survives the round trip verbatim");
});

test("an empty store and a missed query share one friendly message", async () => {
  assert.equal(await executeTool("recall_memories", ""), "(no matching memories saved yet)");
  assert.equal(await executeTool("recall_memories", '{"query":"anything"}'), "(no matching memories saved yet)");
  await executeTool("save_memory", '{"key":"lint","value":"eslint"}');
  assert.equal(await executeTool("recall_memories", '{"query":"kubernetes"}'), "(no matching memories saved yet)");
});

test("saving the same key twice keeps one entry the model can recall", async () => {
  await executeTool("save_memory", '{"key":"database_engine","value":"SQLite","category":"architecture"}');
  await executeTool("save_memory", '{"key":"database_engine","value":"PostgreSQL 16","category":"architecture"}');
  const hits = JSON.parse(await executeTool("recall_memories", '{"query":"database"}'));
  assert.equal(hits.length, 1);
  assert.equal(hits[0].value, "PostgreSQL 16");
  assert.equal(hits[0].category, "architecture");
});
