// tests/4_index_docs_cli.test.js  (Layer 3 — lesson 3.2 delta: src/index_docs.js
// runner executed as a real child process against the stub provider)
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";
import { spawn } from "node:child_process";
import { makeWorkspace, longDoc, removeWorkspace, PKG_ROOT } from "./helpers/workspace.js";
import { startStubProvider } from "./helpers/stub_provider.js";

const SCRIPT = path.join(PKG_ROOT, "src", "index_docs.js");
const stub = await startStubProvider({ dims: 8 });
const stubWide = await startStubProvider({ dims: 3072 });

const made = [];
async function workspace(opts) {
  const ws = await makeWorkspace(opts);
  made.push(ws.root);
  return ws;
}
test.after(async () => {
  await stub.close();
  await stubWide.close();
  for (const root of made) await removeWorkspace(root);
});

async function run(ws, extra = {}) {
  const env = {
    ...process.env,
    LLM_BASE_URL: stub.baseUrl,
    LLM_API_KEY: "sk-test-123",
    LLM_MODEL: "stub-chat",
    EMBEDDING_MODEL: "stub-embed-1",
    ...extra,
  };
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [SCRIPT], { cwd: ws.root, env });
    let out = "";
    let errOut = "";
    child.stdout.on("data", (d) => (out += d));
    child.stderr.on("data", (d) => (errOut += d));
    child.on("error", reject);
    child.on("close", (code) => resolve({ code, out, errOut }));
  });
}

test("package.json exposes the runner under the documented npm script", async () => {
  const pkg = JSON.parse(await fs.readFile(path.join(PKG_ROOT, "package.json"), "utf8"));
  assert.equal(pkg.scripts["index-docs"], "node --env-file=.env src/index_docs.js");
});

test("a successful run prints exactly the two documented lines", async () => {
  const ws = await workspace({ files: { "a.md": longDoc("RUN", 2), "b.txt": "plain text doc\n" } });
  const { code, out, errOut } = await run(ws);
  assert.equal(errOut, "");
  assert.equal(code, 0);
  const lines = out.trimEnd().split(/\r?\n/);
  const index = JSON.parse(await fs.readFile(ws.indexPath(), "utf8"));
  assert.deepEqual(lines, [
    "Indexing documents in docs/ into .agent/rag_index.json...",
    `Indexed ${index.fileCount} files into ${index.chunkCount} chunks (8 dims via stub-embed-1).`,
  ]);
  assert.equal(index.fileCount, 2, "both fixture documents were indexed");
  assert.match(
    lines[1],
    /^Indexed \d+ files into \d+ chunks \(8 dims via stub-embed-1\)\.$/,
    "the summary line's punctuation is part of the transcript"
  );
});

test("the summary numbers come from the index that was just written", async () => {
  const ws = await workspace({ files: { "a.md": longDoc("SUM", 3) } });
  const { out } = await run(ws);
  const index = JSON.parse(await fs.readFile(ws.indexPath(), "utf8"));
  const printed = out.match(/Indexed (\d+) files into (\d+) chunks \((\d+) dims via ([^)]+)\)/);
  assert.ok(printed, `summary line not found in: ${out}`);
  assert.equal(Number(printed[1]), index.fileCount);
  assert.equal(Number(printed[2]), index.chunkCount);
  assert.equal(Number(printed[3]), index.dimensions);
  assert.equal(printed[4], index.model);
});

test("the run creates .agent/ and leaves only the index behind", async () => {
  const ws = await workspace({ files: { "a.md": "# A\nline\n" } });
  await run(ws);
  assert.deepEqual(await fs.readdir(path.join(ws.root, ".agent")), ["rag_index.json"]);
});

test("PIN: EMBEDDING_MODEL falls back to gemini-embedding-001 when .env omits it", async () => {
  const ws = await workspace({ files: { "a.md": "# A\nline\n" } });
  const env = {
    ...process.env,
    LLM_BASE_URL: stub.baseUrl,
    LLM_API_KEY: "sk-test-123",
    LLM_MODEL: "stub-chat",
  };
  delete env.EMBEDDING_MODEL;
  const { code, out } = await new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [SCRIPT], { cwd: ws.root, env });
    let out = "";
    child.stdout.on("data", (d) => (out += d));
    child.on("error", reject);
    child.on("close", (code) => resolve({ code, out }));
  });
  assert.equal(code, 0);
  assert.match(out, /dims via gemini-embedding-001\)\./);
});

test("the lesson's corpus reproduces its on-screen figure: 6 files, 16 chunks, 3072 dims", async () => {
  const ws = await workspace({ realDocs: true });
  const env = {
    ...process.env,
    LLM_BASE_URL: stubWide.baseUrl,
    LLM_API_KEY: "sk-test-123",
    LLM_MODEL: "stub-chat",
  };
  delete env.EMBEDDING_MODEL;
  const { out } = await new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [SCRIPT], { cwd: ws.root, env });
    let out = "";
    child.stdout.on("data", (d) => (out += d));
    child.on("error", reject);
    child.on("close", (code) => resolve({ code, out }));
  });
  assert.equal(
    out.trimEnd().split(/\r?\n/).at(-1),
    "Indexed 6 files into 16 chunks (3072 dims via gemini-embedding-001)."
  );
});

test("a provider outage exits non-zero with the indexing failed banner", async () => {
  const ws = await workspace({ files: { "a.md": "# A\nline\n" } });
  const disarm = stub.failNextEmbed(503, "embed quota exceeded");
  const { code, out, errOut } = await run(ws);
  disarm();
  assert.equal(code, 1);
  assert.equal(out.trimEnd(), "Indexing documents in docs/ into .agent/rag_index.json...");
  assert.equal(errOut.trimEnd(), "Indexing failed: Embed HTTP 503: embed quota exceeded");
});

test("an unreachable provider fails the same way instead of hanging", async () => {
  const ws = await workspace({ files: { "a.md": "# A\nline\n" } });
  const { code, errOut } = await run(ws, { LLM_BASE_URL: "http://127.0.0.1:1" });
  assert.equal(code, 1);
  assert.match(errOut, /^Indexing failed: /);
  await assert.rejects(() => fs.stat(ws.indexPath()), (err) => err.code === "ENOENT");
});
