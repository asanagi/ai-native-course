// tests/5_cli_fetch.test.js  (Layer 3 — lesson 3.4 delta: the fetch turn on screen)
// src/cli.js runs as a real child process. Because the host guard makes a local
// origin unusable, the child is preloaded with tests/helpers/web_fixture.mjs
// (--import), which answers a fixed public URL map and refuses everything else,
// so the run stays offline while the shipped cli/tools/agent code is real.
import test from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { spawn } from "node:child_process";
import { makeWorkspace, writeIndex, removeWorkspace, PKG_ROOT } from "./helpers/workspace.js";
import { startStubProvider, toolCallMessage } from "./helpers/stub_provider.js";
import { writeWebFixture } from "./helpers/fake_fetch.js";

const CLI = path.join(PKG_ROOT, "src", "cli.js");
const LOADER = path.join(PKG_ROOT, "tests", "helpers", "web_fixture.mjs");
const stub = await startStubProvider({ dims: 3 });

const GUIDE_URL = "https://docs.fixture.test/refund.html";
const GUIDE_PAGE = {
  body:
    "<html><head><title>Refunds</title><style>body{color:#000}</style></head>" +
    "<body><h1>Refund Policy</h1><nav>home | pricing</nav>" +
    "<p>Cancel within 14 days for a prorated refund.</p>" +
    "<script>analytics.track()</script></body></html>",
  contentType: "text/html; charset=utf-8",
};
// Two chunks so the same turn proves search_knowledge rendering too.
const RAG_CHUNKS = [
  { id: "docs/x.md#1", source: "docs/x.md", startLine: 1, endLine: 2, text: "refund note", embedding: [1, 0, 0] },
  { id: "docs/x.md#2", source: "docs/x.md", startLine: 2, endLine: 3, text: "refund note", embedding: [0, 1, 0] },
];

const made = [];
async function cliWorkspace() {
  const ws = await makeWorkspace({ realDocs: true, realSkills: true, agentsMd: true });
  made.push(ws.root);
  await writeIndex(ws.root, { chunks: RAG_CHUNKS, dims: 3 });
  await writeWebFixture(path.join(ws.root, "web_pages.json"), {
    [GUIDE_URL]: GUIDE_PAGE,
    "https://example.com/": { body: "<html><body><p>missing</p></body></html>", status: 404 },
  });
  return ws;
}

function runCli(ws, inputs, extraEnv = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [`--import=${pathToFileURL(LOADER).href}`, CLI], {
      cwd: ws.root,
      env: {
        ...process.env,
        LLM_BASE_URL: stub.baseUrl,
        LLM_API_KEY: "sk-test-123",
        LLM_MODEL: "stub-chat",
        EMBEDDING_MODEL: "stub-embed-1",
        AC3_WEB_FIXTURE: path.join(ws.root, "web_pages.json"),
        ...extraEnv,
      },
    });
    let out = "";
    let errOut = "";
    let closed = false;
    const killer = setTimeout(() => child.kill(), 25000);
    child.stdout.setEncoding("utf8");
    child.stdout.on("data", (d) => (out += d));
    child.stderr.setEncoding("utf8");
    child.stderr.on("data", (d) => (errOut += d));
    // rl.question listens for one line at a time, so wait for the prompt to come
    // back before feeding the next command.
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
      const lines = out.split(/\r?\n/).flatMap((l) => l.split("You > "));
      resolve({ code, lines, out, errOut });
    });
  });
}

test.after(async () => {
  await stub.close();
  for (const root of made) await removeWorkspace(root);
});

test("the fetch turn prints the tool call with the model's own argument text", async () => {
  const ws = await cliWorkspace();
  stub.setChat([
    toolCallMessage("fetch_url", { url: GUIDE_URL }),
    {
      role: "assistant",
      content: "Cancellations inside 14 days are prorated [Source: https://docs.fixture.test/refund.html].",
    },
  ]);
  const { lines, errOut, code } = await runCli(ws, [`read ${GUIDE_URL}`, "/exit"]);
  assert.equal(errOut, "");
  assert.equal(code, 0);
  assert.ok(
    lines.includes(`  [Tool] fetch_url({"url":"${GUIDE_URL}"})`),
    `got: ${JSON.stringify(lines.slice(0, 10))}`
  );
});

test("the result preview is the citation line alone, not the whole page", async () => {
  const ws = await cliWorkspace();
  stub.setChat([
    toolCallMessage("fetch_url", { url: GUIDE_URL }),
    { role: "assistant", content: "done" },
  ]);
  const { lines } = await runCli(ws, [`read ${GUIDE_URL}`, "/exit"]);
  assert.ok(
    lines.includes(`  [Result] [Source: ${GUIDE_URL}]`),
    `got: ${JSON.stringify(lines.slice(0, 10))}`
  );
  assert.ok(!lines.some((l) => l.includes("prorated refund")), "page body must not be printed");
  assert.ok(!lines.some((l) => l.includes("analytics")), "script body must not reach the terminal");
});

test("the cited answer reaches the terminal verbatim", async () => {
  const ws = await cliWorkspace();
  const answer = "Cancellations inside 14 days are prorated [Source: https://docs.fixture.test/refund.html].";
  stub.setChat([toolCallMessage("fetch_url", { url: GUIDE_URL }), { role: "assistant", content: answer }]);
  const { lines } = await runCli(ws, [`read ${GUIDE_URL}`, "/exit"]);
  assert.ok(lines.includes(`Agent > ${answer}`), `got: ${JSON.stringify(lines.slice(0, 12))}`);
});

test("a blocked host prints the lesson's tool error line", async () => {
  const ws = await cliWorkspace();
  stub.setChat([
    toolCallMessage("fetch_url", { url: "http://127.0.0.1:3000/" }),
    { role: "assistant", content: "That request was blocked." },
  ]);
  const { lines } = await runCli(ws, ["try 127.0.0.1:3000", "/exit"]);
  assert.ok(
    lines.includes('  [Tool] fetch_url({"url":"http://127.0.0.1:3000/"})'),
    `got: ${JSON.stringify(lines.slice(0, 10))}`
  );
  assert.ok(
    lines.includes("  [Result] Tool Error (fetch_url): Blocked local or private host: 127.0.0.1"),
    `got: ${JSON.stringify(lines.slice(0, 10))}`
  );
});

test("PIN: lesson 3.4 drops the [Hit #n] renderer that 3.3 added", async () => {
  const ws = await cliWorkspace();
  stub.setEmbed(() => [[1, 0, 0]]);
  stub.setChat([
    toolCallMessage("search_knowledge", { query: "refund" }),
    { role: "assistant", content: "from the index" },
  ]);
  const { lines } = await runCli(ws, ["refund?", "/exit"]);
  assert.ok(!lines.some((l) => l.includes("[Hit #")), "3.4 renders hits as a collapsed preview");
  const preview = lines.find((l) => l.startsWith("  [Result]"));
  assert.ok(preview?.startsWith("  [Result] [ { \"id\": \"docs/x.md#1\""), `got: ${preview}`);
  stub.setEmbed(null);
});

test("PIN: an url outside the fixture proves the suite never leaves the machine", async () => {
  const ws = await cliWorkspace();
  stub.setChat([
    toolCallMessage("fetch_url", { url: "https://www.google.com/" }),
    { role: "assistant", content: "unreachable here" },
  ]);
  const { lines } = await runCli(ws, ["fetch google", "/exit"]);
  const preview = lines.find((l) => l.startsWith("  [Result] Tool Error (fetch_url):"));
  assert.ok(preview, `got: ${JSON.stringify(lines.slice(0, 10))}`);
  assert.ok(preview.includes("offline web fixture has no page for"));
});

test("a fetch and a search share one session without disturbing the banner", async () => {
  const ws = await cliWorkspace();
  stub.setChat([
    toolCallMessage("fetch_url", { url: GUIDE_URL }),
    { role: "assistant", content: "web answer [Source: x]" },
    toolCallMessage("search_files", { query: "CLAUSE-REF-30" }),
    { role: "assistant", content: "file answer" },
  ]);
  const { lines, code } = await runCli(ws, [`read ${GUIDE_URL}`, "where is the clause?", "/exit"]);
  assert.equal(code, 0);
  assert.match(lines[0], /^RAG Agent Ready\. Rules: AGENTS\.md \| Skills: 2 \| Memories: 0 \| RAG: 2 chunks\.$/);
  assert.ok(lines.includes("Agent > web answer [Source: x]"));
  assert.ok(lines.includes("Agent > file answer"));
  assert.ok(lines.some((l) => l.startsWith("  [Result] docs/billing-policy.md:3:")));
});
