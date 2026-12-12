// tests/6_transcript_golden.test.js  (Layer 3+ — lesson 3.4 on-screen golden)
// Reproduces the transcript block of agent_class3/lesson3_4 (the example.com turn
// and the 127.0.0.1 turn) from the shipped code, driven through the real CLI with
// the offline web fixture. If the lesson page ever stops matching the sample, this
// file is where it shows up.
import test from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { spawn } from "node:child_process";
import { makeWorkspace, writeIndex, removeWorkspace, PKG_ROOT } from "./helpers/workspace.js";
import { startStubProvider, toolCallMessage } from "./helpers/stub_provider.js";
import { writeWebFixture, installFakeFetch } from "./helpers/fake_fetch.js";
import { executeTool } from "../src/tools.js";
import { fetchWebPage } from "../src/web_fetch.js";

const CLI = path.join(PKG_ROOT, "src", "cli.js");
const LOADER = path.join(PKG_ROOT, "tests", "helpers", "web_fixture.mjs");
const stub = await startStubProvider({ dims: 3 });

// Mirrors the shape of the real IANA example page: inline CSS, a script-free body.
const EXAMPLE_HTML =
  "<!doctype html><html><head><title>Example Domain</title>" +
  "<style>body{margin:0 auto;font:16px/1.6 Helvetica,sans-serif}</style></head><body><div>" +
  "<h1>Example Domain</h1><p>This domain is for use in illustrative examples in documents. " +
  "You may use this domain without prior coordination.</p><p><strong>More information...</strong></p>" +
  "</div></body></html>";

// The lesson's two turns, in order, with the lesson's own replies.
const TURNS = [
  toolCallMessage("fetch_url", { url: "https://example.com" }),
  {
    role: "assistant",
    content:
      "`example.com` is an Example Domain reserved for use in documentation examples without requiring permission [Source: https://example.com/].",
  },
  toolCallMessage("fetch_url", { url: "http://127.0.0.1:3000/" }),
  {
    role: "assistant",
    content: "That request was blocked because `127.0.0.1` is a local/private host rejected by the URL guard.",
  },
];

const made = [];
async function cliWorkspace() {
  const ws = await makeWorkspace({ realDocs: true, realSkills: true, agentsMd: true });
  made.push(ws.root);
  await writeIndex(ws.root, { chunks: [], dims: 3 });
  await writeWebFixture(path.join(ws.root, "web_pages.json"), {
    "https://example.com/": { body: EXAMPLE_HTML, contentType: "text/html; charset=utf-8" },
  });
  return ws;
}

async function runLessonSession(ws, inputs) {
  const child = spawn(process.execPath, [`--import=${pathToFileURL(LOADER).href}`, CLI], {
    cwd: ws.root,
    env: {
      ...process.env,
      LLM_BASE_URL: stub.baseUrl,
      LLM_API_KEY: "sk-test-123",
      LLM_MODEL: "stub-chat",
      EMBEDDING_MODEL: "stub-embed-1",
      AC3_WEB_FIXTURE: path.join(ws.root, "web_pages.json"),
    },
  });
  let out = "";
  let closed = false;
  const killer = setTimeout(() => child.kill(), 25000);
  child.stdout.setEncoding("utf8");
  child.stdout.on("data", (d) => (out += d));
  child.stderr.setEncoding("utf8");
  child.stderr.on("data", (d) => (out += d));
  const prompts = () => out.split("You > ").length - 1;
  const waitFor = (pred) =>
    new Promise((res, rej) => {
      const started = Date.now();
      const tick = setInterval(() => {
        if (pred() || closed) {
          clearInterval(tick);
          return res();
        }
        if (Date.now() - started > 15000) {
          clearInterval(tick);
          rej(new Error(`cli stalled; out=${out}`));
        }
      }, 25);
    });
  await new Promise((resolve, reject) => {
    child.on("error", reject);
    child.on("close", () => {
      closed = true;
      clearTimeout(killer);
      resolve();
    });
    (async () => {
      await waitFor(() => prompts() >= 1);
      for (const [i, line] of inputs.entries()) {
        child.stdin.write(`${line}\n`);
        await waitFor(() => prompts() >= i + 2);
      }
      child.stdin.end();
    })().catch(reject);
  });
  return out.split(/\r?\n/).flatMap((l) => l.split("You > "));
}

test.after(async () => {
  await stub.close();
  for (const root of made) await removeWorkspace(root);
});

test("the lesson block appears on screen line for line, in order", async () => {
  const ws = await cliWorkspace();
  stub.setChat(TURNS);
  const lines = await runLessonSession(ws, [
    "Fetch https://example.com and summarize what that page says with a source citation.",
    "Try fetching http://127.0.0.1:3000/ as well.",
    "/exit",
  ]);
  const expected = [
    '  [Tool] fetch_url({"url":"https://example.com"})',
    "  [Result] [Source: https://example.com/]",
    `Agent > ${TURNS[1].content}`,
    '  [Tool] fetch_url({"url":"http://127.0.0.1:3000/"})',
    "  [Result] Tool Error (fetch_url): Blocked local or private host: 127.0.0.1",
    `Agent > ${TURNS[3].content}`,
  ];
  let cursor = -1;
  for (const want of expected) {
    const at = lines.indexOf(want, cursor + 1);
    assert.ok(at > cursor, `${JSON.stringify(want)} not found after index ${cursor} in ${JSON.stringify(lines)}`);
    cursor = at;
  }
});

test("the fetched text is the cleaned page, with no css or tags", async () => {
  const fake = installFakeFetch(() => ({
    body: EXAMPLE_HTML,
    contentType: "text/html; charset=utf-8",
  }));
  try {
    const out = await executeTool("fetch_url", { url: "https://example.com" });
    assert.ok(out.includes("Example Domain"));
    assert.ok(out.includes("illustrative examples in documents"));
    assert.ok(!out.includes("<"), `markup leaked: ${out.slice(0, 120)}`);
    assert.ok(!out.includes("margin"), "inline CSS leaked into context");
    assert.ok(!out.includes("sans-serif"));
  } finally {
    fake.restore();
  }
});

test("the citation's trailing slash comes from url normalisation, not the transcript", async () => {
  assert.equal(new URL("https://example.com").href, "https://example.com/");
  const fake = installFakeFetch(() => ({ body: "x", contentType: "text/plain" }));
  try {
    const page = await fetchWebPage("https://example.com");
    assert.equal(page.url, "https://example.com/");
  } finally {
    fake.restore();
  }
});

test("the answer's citation is a url the tool actually returned in that session", async () => {
  const ws = await cliWorkspace();
  stub.setChat(TURNS);
  const lines = await runLessonSession(ws, ["Fetch https://example.com", "/exit"]);
  const cited = lines
    .find((l) => l.startsWith("Agent > "))
    ?.match(/\[Source:\s*([^\]]+)\]/)[1];
  const returned = lines
    .find((l) => l.startsWith("  [Result] [Source: "))
    ?.match(/^  \[Result\] \[Source: (.+)\]$/)[1];
  assert.equal(cited, "https://example.com/");
  assert.equal(cited, returned, "the reply cites something that was never retrieved");
});

test("PIN: the guard sentence survives the terminal's 120 character preview cap", async () => {
  const preview = "  [Result] Tool Error (fetch_url): Blocked local or private host: 127.0.0.1";
  assert.ok(preview.length <= 120 + "  [Result] ".length);
  const ws = await cliWorkspace();
  stub.setChat(TURNS.slice(2));
  const lines = await runLessonSession(ws, ["try the loopback url", "/exit"]);
  assert.ok(lines.includes(preview), `got: ${JSON.stringify(lines.slice(0, 8))}`);
});

test("http is as fetchable as https, exactly as the protocol gate claims", async () => {
  const fake = installFakeFetch(() => ({ body: "<p>plain http page</p>", contentType: "text/html" }));
  try {
    const page = await fetchWebPage("http://example.org/doc");
    assert.equal(page.url, "http://example.org/doc");
    assert.equal(page.text, "plain http page");
  } finally {
    fake.restore();
  }
});

test("the lesson's metadata example is the blocked host it names", async () => {
  await assert.rejects(
    () => fetchWebPage("http://169.254.169.254/latest/meta-data/"),
    /Blocked local or private host: 169\.254\.169\.254/
  );
});
