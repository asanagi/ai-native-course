// tests/4_cli_rag.test.js  (Layer 3 — lesson 3.3 delta: src/cli.js RAG surface)
// src/cli.js is driven as a real child process: stdin lines are fed to its readline
// loop and the captured stdout is asserted against the lesson's rendering.
import test from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { spawn } from "node:child_process";
import { makeWorkspace, writeIndex, removeWorkspace, PKG_ROOT } from "./helpers/workspace.js";
import { startStubProvider, toolCallMessage } from "./helpers/stub_provider.js";

const CLI = path.join(PKG_ROOT, "src", "cli.js");
const stub = await startStubProvider({ dims: 3 });

// Query vector [1,0,0] against these chunk vectors gives exact 4-dp scores.
const RANKED = [
  { tag: "one", embedding: [1, 0, 0] },
  { tag: "two", embedding: [0.6, 0.8, 0] },
  { tag: "three", embedding: [0, 1, 0] },
  { tag: "four", embedding: [-0.6, 0.8, 0] },
].map((c, i) => ({
  id: `docs/x.md#${i + 1}`,
  source: "docs/x.md",
  startLine: i + 1,
  endLine: i + 2,
  text: `refund note ${c.tag}`,
  embedding: c.embedding,
}));

const made = [];
async function cliWorkspace({ chunks }) {
  const ws = await makeWorkspace({ realDocs: true, realSkills: true, agentsMd: true });
  made.push(ws.root);
  await ws.writeDoc("x.md", "# X\nrefund note one\nrefund note two\n");
  if (chunks) await writeIndex(ws.root, { chunks, dims: 3 });
  return ws;
}

function runCli(ws, inputs, extraEnv = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [CLI], {
      cwd: ws.root,
      env: {
        ...process.env,
        LLM_BASE_URL: stub.baseUrl,
        LLM_API_KEY: "sk-test-123",
        LLM_MODEL: "stub-chat",
        EMBEDDING_MODEL: "stub-embed-1",
        ...extraEnv,
      },
    });
    let out = "";
    let errOut = "";
    let closed = false;
    const killer = setTimeout(() => child.kill(), 25000);
    child.stdout.setEncoding("utf8");
    child.stdout.on("data", (d) => {
      out += d;
    });
    child.stderr.setEncoding("utf8");
    child.stderr.on("data", (d) => {
      errOut += d;
    });
    // rl.question only listens for one line at a time: anything typed while the
    // agent is still replying is emitted with no listener and lost. So feed one
    // line and wait for the loop to re-arm (its "You > " prompt reappears)
    // before sending the next one.
    const prompts = () => out.split("You > ").length - 1;
    const waitFor = (pred, label) =>
      new Promise((res, rej) => {
        const started = Date.now();
        const tick = setInterval(() => {
          if (pred()) {
            clearInterval(tick);
            return res();
          }
          if (Date.now() - started > 15000) {
            clearInterval(tick);
            return rej(new Error(`timeout waiting for ${label}; out=${out}`));
          }
        }, 25);
      });
    (async () => {
      await waitFor(() => prompts() >= 1 || closed, "the first prompt");
      for (const [i, line] of inputs.entries()) {
        child.stdin.write(`${line}\n`);
        await waitFor(() => prompts() >= i + 2 || closed, `the prompt after "${line}"`);
      }
      child.stdin.end();
    })().catch(reject);
    child.on("error", reject);
    child.on("close", (code) => {
      closed = true;
      clearTimeout(killer);
      // readline's "\nYou > " prompt has no trailing newline, so the first line of
      // each reply is glued to it; cut the captured stream back into real lines.
      const lines = out.split(/\r?\n/).flatMap((l) => l.split("You > "));
      resolve({ code, lines, out, errOut });
    });
  });
}

test.after(async () => {
  await stub.close();
  for (const root of made) await removeWorkspace(root);
});

test("the startup banner counts the chunks in the index", async () => {
  const ws = await cliWorkspace({ chunks: RANKED });
  const { lines, code } = await runCli(ws, ["/exit"]);
  assert.equal(code, 0);
  assert.equal(
    lines[0],
    "RAG Agent Ready. Rules: AGENTS.md | Skills: 2 | Memories: 0 | RAG: 4 chunks."
  );
  assert.equal(
    lines[1],
    "Commands: /rag, /skills, /context, /memories, /history, /compact, /clear, /exit"
  );
});

test("an unindexed workspace says so instead of failing to start", async () => {
  const ws = await cliWorkspace({ chunks: null });
  const { lines } = await runCli(ws, ["/rag", "/exit"]);
  assert.match(lines[0], /RAG: not indexed\.$/);
  assert.ok(
    lines.includes("No .agent/rag_index.json found. Run: npm run index-docs"),
    `got: ${JSON.stringify(lines.slice(0, 8))}`
  );
});

test("/rag prints the index stats line", async () => {
  const ws = await cliWorkspace({ chunks: RANKED });
  const { lines } = await runCli(ws, ["/rag", "/exit"]);
  assert.ok(lines.includes("RAG Index: 4 chunks across 1 files (3 dims, stub-embed-1)."));
});

test("a search_knowledge turn renders the tool call and its top hits", async () => {
  const ws = await cliWorkspace({ chunks: RANKED });
  stub.setEmbed(() => [[1, 0, 0]]);
  stub.setChat([
    toolCallMessage("search_knowledge", { query: "refund" }),
    { role: "assistant", content: "Answer grounded in docs/x.md." },
  ]);
  const { lines, errOut } = await runCli(ws, ["refund?", "/exit"]);
  assert.equal(errOut, "");
  assert.ok(lines.includes('  [Tool] search_knowledge({"query":"refund"})'));
  // The renderer keeps only the first three hits.
  assert.ok(lines.includes("  [Hit #1] docs/x.md#1 (L1-2) score=1 (vec=1, lex=1)"));
  assert.ok(lines.includes("  [Hit #2] docs/x.md#2 (L2-3) score=0.72 (vec=0.6, lex=1)"));
  assert.ok(lines.includes("  [Hit #3] docs/x.md#3 (L3-4) score=0.3 (vec=0, lex=1)"));
  assert.ok(!lines.some((l) => l.includes("[Hit #4]")));
  assert.ok(lines.includes("Agent > Answer grounded in docs/x.md."));
  stub.setEmbed(null);
});

test("a non-RAG tool still renders the single-line result preview", async () => {
  const ws = await cliWorkspace({ chunks: RANKED });
  stub.setChat([
    toolCallMessage("search_files", { query: "CLAUSE-REF-30" }),
    { role: "assistant", content: "Found it." },
  ]);
  const { lines } = await runCli(ws, ["where is the clause?", "/exit"]);
  assert.ok(lines.some((l) => l.startsWith("  [Tool] search_files(")));
  const preview = lines.find((l) => l.startsWith("  [Result]"));
  assert.ok(preview, `no [Result] line in ${JSON.stringify(lines.slice(0, 12))}`);
  assert.match(preview, /^  \[Result\] docs\/billing-policy\.md:3: /);
});

test("PIN: a search_knowledge outage is shown as a result preview, not a hit list", async () => {
  const ws = await cliWorkspace({ chunks: null });
  stub.setChat([
    toolCallMessage("search_knowledge", { query: "refund" }),
    { role: "assistant", content: "Index missing." },
  ]);
  const { lines } = await runCli(ws, ["refund?", "/exit"]);
  assert.ok(!lines.some((l) => l.includes("[Hit #")));
  assert.ok(
    lines.some((l) => l.startsWith("  [Result] Tool Error (search_knowledge):")),
    `got: ${JSON.stringify(lines.slice(0, 12))}`
  );
});

test("the conversation stays usable across turns and /history reflects it", async () => {
  const ws = await cliWorkspace({ chunks: RANKED });
  stub.setChat([
    { role: "assistant", content: "first answer" },
    { role: "assistant", content: "second answer" },
  ]);
  // Slash commands are answered locally, so the second reply needs a second prompt.
  const { lines } = await runCli(ws, ["hello", "again", "/history", "/exit"]);
  assert.ok(lines.includes("Agent > first answer"));
  assert.ok(lines.includes("Agent > second answer"), `got: ${JSON.stringify(lines)}`);
  const histStart = lines.findIndex((l) => l.startsWith("Messages in context ("));
  assert.ok(histStart > -1, `no /history output in ${JSON.stringify(lines)}`);
  const history = lines.slice(histStart);
  assert.ok(history.some((l) => l.includes("] user: hello")), `got: ${JSON.stringify(history)}`);
  assert.ok(history.some((l) => l.includes("] assistant: first answer")));
  assert.ok(history.some((l) => l.includes("] user: again")));
});
