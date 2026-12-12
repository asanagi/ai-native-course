// tests/1_memory_store.test.js  (Layer 1 + 2 — lesson 2.2 delta: src/memory.js)
// The 56 new lines are a plain-JSON disk store, so these run against the real file
// system inside a throwaway workspace. memory.js resolves MEMORY_DIR from
// process.cwd() at module load, hence the chdir before the import.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { makeWorkspace, removeWorkspace, PKG_ROOT } from "./helpers/workspace.js";

const ws = await makeWorkspace();
process.chdir(ws.root);

const { readMemories, saveMemory, recallMemories, MEMORY_DIR, MEMORY_FILE } = await import(
  pathToFileURL(path.join(PKG_ROOT, "src", "memory.js")).href
);

test.after(async () => {
  process.chdir(PKG_ROOT);
  await removeWorkspace(ws.root);
});

// Every test starts from an empty disk so ordering claims stay meaningful.
test.beforeEach(async () => {
  await fs.rm(MEMORY_DIR, { recursive: true, force: true });
});

test("PIN: the store is .agent/memory.json under the launch directory", async () => {
  assert.equal(MEMORY_DIR, path.resolve(process.cwd(), ".agent"));
  assert.equal(path.basename(MEMORY_DIR), ".agent");
  assert.equal(path.basename(MEMORY_FILE), "memory.json");
  // The lesson's third checkpoint: personal memories must stay out of git.
  const gitignore = await fs.readFile(path.join(PKG_ROOT, ".gitignore"), "utf8");
  assert.ok(gitignore.split(/\r?\n/).includes(".agent/"), `gitignore: ${JSON.stringify(gitignore)}`);
});

test("readMemories returns an empty list before the first save", async () => {
  assert.deepEqual(await readMemories(), []);
  await fs.access(MEMORY_FILE).then(
    () => assert.fail("nothing should have created the file yet"),
    () => {}
  );
});

test("saveMemory creates .agent/ on demand and reports what it stored", async () => {
  const res = await saveMemory({ key: "database_engine", value: "PostgreSQL 16", category: "project" });
  assert.equal(res.status, "saved");
  assert.equal(res.total, 1);
  assert.equal(res.entry.key, "database_engine");
  assert.equal(res.entry.value, "PostgreSQL 16");
  assert.equal(res.entry.category, "project");
  const back = await readMemories();
  assert.deepEqual(back, [res.entry]);
});

test("the file is human-readable JSON, indented and newline-terminated", async () => {
  await saveMemory({ key: "test_runner", value: "Vitest" });
  const raw = await fs.readFile(MEMORY_FILE, "utf8");
  assert.ok(raw.endsWith("]\n"), "the store must stay diff-friendly for editors and git");
  assert.equal(raw, JSON.stringify(JSON.parse(raw), null, 2) + "\n");
  assert.ok(raw.includes('\n  {\n    "key": "test_runner"'), `got: ${JSON.stringify(raw)}`);
});

test("an entry records an ISO timestamp", async () => {
  const { entry } = await saveMemory({ key: "module_export_style", value: "named" });
  assert.equal(Object.keys(entry).join(","), "key,value,category,updatedAt");
  assert.equal(new Date(entry.updatedAt).toISOString(), entry.updatedAt);
});

test("category defaults to fact, including for blank and null", async () => {
  assert.equal((await saveMemory({ key: "a", value: "1" })).entry.category, "fact");
  assert.equal((await saveMemory({ key: "b", value: "2", category: "" })).entry.category, "fact");
  assert.equal((await saveMemory({ key: "c", value: "3", category: null })).entry.category, "fact");
});

test("keys, values and categories are trimmed", async () => {
  const { entry } = await saveMemory({ key: "  db_engine ", value: "  Postgres  ", category: "  rule  " });
  assert.deepEqual([entry.key, entry.value, entry.category], ["db_engine", "Postgres", "rule"]);
});

test("PIN: memory.js coerces instead of validating, so odd payloads still save", async () => {
  const numbers = await saveMemory({ key: 4040, value: 16 });
  assert.deepEqual([numbers.entry.key, numbers.entry.value], ["4040", "16"]);
  // A tool call that forgets the required key stores under the literal "undefined".
  const missing = await saveMemory({ value: "no key given" });
  assert.equal(missing.entry.key, "undefined");
});

test("saving an existing key updates it in place instead of duplicating", async () => {
  await saveMemory({ key: "database_engine", value: "SQLite" });
  await saveMemory({ key: "test_runner", value: "Vitest" });
  const res = await saveMemory({ key: "database_engine", value: "PostgreSQL 16" });
  assert.equal(res.total, 2, "an upsert must not grow the store");
  const items = await readMemories();
  assert.deepEqual(items.map((m) => m.key), ["database_engine", "test_runner"], "position is preserved");
  assert.equal(items[0].value, "PostgreSQL 16");
});

test("PIN: a JSON object on disk reads as empty, but a corrupt file throws", async () => {
  await fs.mkdir(MEMORY_DIR, { recursive: true });
  await fs.writeFile(MEMORY_FILE, JSON.stringify({ key: "not a list" }), "utf8");
  assert.deepEqual(await readMemories(), [], "Array.isArray guards the shape");
  await fs.writeFile(MEMORY_FILE, "{oops", "utf8");
  await assert.rejects(() => readMemories(), SyntaxError);
});

test("an empty recall returns every memory in stored order", async () => {
  await saveMemory({ key: "one", value: "1" });
  await saveMemory({ key: "two", value: "2" });
  assert.deepEqual((await recallMemories()).map((m) => m.key), ["one", "two"]);
  assert.deepEqual((await recallMemories("")).map((m) => m.key), ["one", "two"]);
  assert.deepEqual((await recallMemories(undefined)).map((m) => m.key), ["one", "two"]);
});

test("underscored keys answer a spaced query, and vice versa", async () => {
  await saveMemory({ key: "test_runner", value: "Vitest", category: "project" });
  assert.equal((await recallMemories("test runner")).length, 1, "the lesson's mismatch trap");
  assert.equal((await recallMemories("test_runner")).length, 1, "the tokenizer splits on _");
  assert.equal((await recallMemories("TEST RUNNER")).length, 1, "matching is case-folded");
});

test("connecting words are dropped, so a sentence still finds both facts", async () => {
  await saveMemory({ key: "database_engine", value: "PostgreSQL 16" });
  await saveMemory({ key: "test_runner", value: "Vitest" });
  await saveMemory({ key: "deploy_target", value: "Cloud Run" });
  const hits = await recallMemories("which database or test runner do we use?");
  assert.deepEqual(hits.map((m) => m.key).sort(), ["database_engine", "test_runner"]);
});

test("PIN: a query of nothing but stop words returns the whole store", async () => {
  await saveMemory({ key: "database_engine", value: "PostgreSQL 16" });
  await saveMemory({ key: "test_runner", value: "Vitest" });
  const all = await recallMemories("and the or");
  assert.deepEqual(all.map((m) => m.key), ["database_engine", "test_runner"]);
});

test("results rank by how many query tokens they match", async () => {
  await saveMemory({ key: "port_number", value: "the app listens on 4040" });
  await saveMemory({ key: "database_engine", value: "PostgreSQL 16" });
  const hits = await recallMemories("port 4040 database");
  assert.deepEqual(hits.map((m) => m.key), ["port_number", "database_engine"]);
});

test("the category is part of the haystack", async () => {
  await saveMemory({ key: "no_sql", value: "Firestore", category: "architecture" });
  await saveMemory({ key: "lint", value: "eslint", category: "rule" });
  const hits = await recallMemories("architecture");
  assert.deepEqual(hits.map((m) => m.key), ["no_sql"]);
});

test("a query that matches nothing returns an empty list", async () => {
  await saveMemory({ key: "test_runner", value: "Vitest" });
  assert.deepEqual(await recallMemories("kubernetes"), []);
});

test("comma and semicolon lists narrow the recall too", async () => {
  await saveMemory({ key: "database_engine", value: "PostgreSQL 16" });
  await saveMemory({ key: "cache", value: "Redis" });
  await saveMemory({ key: "test_runner", value: "Vitest" });
  const hits = await recallMemories("database_engine,cache");
  assert.deepEqual(hits.map((m) => m.key).sort(), ["cache", "database_engine"]);
});
