// tests/4_transcript_golden.test.js  (Layer 4 — the page's §3 walkthrough, replayed end to end)
// Both halves of the lesson run together here: the shipped page script driving a real fetch into the
// shipped server child process, with only the provider replaced. The prompt is lesson 1.5 §3's own
// sentence, copied verbatim.
import test, { before, after } from "node:test";
import assert from "node:assert/strict";
import { makeWorkspace, removeWorkspace, readShipped } from "./helpers/workspace.js";
import { startStubLLM, chat, toolCallMessage } from "./helpers/stub_llm.js";
import { startServer } from "./helpers/serve.js";
import { loadPage, boxes, until } from "./helpers/page.js";
import { makeRunner } from "./helpers/run.js";

const PAGE_PROMPT = "List the files in src/, read server.js, and summarize how the HTTP bridge works.";
const ANSWER =
  "server.js maps GET /api/chat to runAgentTurn(), collects tool_start/tool_end events into steps[] and answers { steps, reply }.";

// The browser's fetch(), pointed at the real child server instead of its own origin.
function browserFetch(base) {
  return async (route, init) => {
    const res = await fetch(base + route, { method: init && init.method });
    const text = await res.text();
    return {
      ok: res.ok,
      status: res.status,
      statusText: res.statusText,
      async json() {
        return JSON.parse(text);
      },
      async text() {
        return text;
      },
    };
  };
}

const stub = await startStubLLM();
let ws;
let srv;

before(async () => {
  ws = await makeWorkspace();
  srv = await startServer({ ws, stub });
});
after(async () => {
  if (srv) await srv.stop();
  await removeWorkspace(ws.root);
  await stub.close();
});

// Boots the shipped page and types the §3 prompt into it. The server keeps one shared transcript for
// the whole file, so opening the studio starts by resetting it the way a fresh page load would.
async function openStudio() {
  await srv.post("/api/reset");
  const doc = loadPage(await readShipped("public/index.html"), browserFetch(srv.base));
  return { doc, input: doc.byId.get("promptInput"), form: doc.byId.get("chatForm") };
}

async function ask(page, message) {
  page.input.value = message;
  await page.form.dispatch("submit", { preventDefault() {} });
}

// The socket round trip is real, so wait for the boxes rather than for a guessed delay. Counting
// assistant boxes is the reliable "the turn is over" signal, because the waiting note occupies the
// same slot a tool card will.
const paint = (page, n) => until(() => page.doc.byId.get("log").children.length >= n, `${n} boxes in the log`);
const answered = (page, n) => until(() => boxes(page.doc).filter((b) => b.cls === "msg assistant").length >= n, `${n} answers in the log`);
const shown = (page, text) => until(() => boxes(page.doc).some((b) => b.text === text), `the card "${text}"`);

test("§3: the studio page really is what GET / returns", async () => {
  const res = await srv.get("/");
  assert.equal(res.text, await readShipped("public/index.html"));
});

test("§3: the walkthrough prompt produces two tool cards and the answer, in one paint", async () => {
  stub.reset();
  stub.setScript([
    toolCallMessage("list_dir", { path: "src" }, "g1"),
    toolCallMessage("read_file", { path: "src/server.js" }, "g2"),
    chat(ANSWER),
  ]);
  const page = await openStudio();
  await ask(page, PAGE_PROMPT);
  // The user's own message is on screen before anything else, and no answer has landed yet.
  assert.deepEqual(boxes(page.doc).map((b) => b.cls).slice(0, 1), ["msg user"]);
  assert.equal(boxes(page.doc).some((b) => b.cls === "msg assistant"), false);
  await paint(page, 4);

  const rendered = boxes(page.doc);
  assert.deepEqual(rendered.map((b) => b.cls), ["msg user", "tool", "tool", "msg assistant"]);
  assert.equal(rendered[0].text, PAGE_PROMPT);
  assert.equal(rendered[1].text.startsWith('Tool: list_dir({"path":"src"})\nResult: '), true, rendered[1].text.slice(0, 60));
  assert.ok(rendered[1].text.includes("server.js"), rendered[1].text);
  assert.ok(rendered[2].text.startsWith('Tool: read_file({"path":"src/server.js"})\nResult: // src/server.js'), rendered[2].text.slice(0, 80));
  assert.equal(rendered[3].text, ANSWER);
  assert.equal(stub.requests.length, 3, "step, tool, tool, answer");
});

test("§3: the second card is the real server.js, cut at the page's own 240-character limit", async () => {
  stub.reset();
  stub.setScript([
    toolCallMessage("read_file", { path: "src/server.js" }, "g3"),
    chat("read"),
  ]);
  const page = await openStudio();
  await ask(page, PAGE_PROMPT);
  await paint(page, 3); // user, the finished tool card, the answer
  const source = await readShipped("src/server.js");
  assert.ok(source.length > 240, "the point of the preview rule");
  const card = boxes(page.doc)[1].text;
  assert.equal(card, `Tool: read_file({"path":"src/server.js"})\nResult: ${source.slice(0, 240)}...`);
});

test("§3: the model is shown the same source the reader is told it will summarise", async () => {
  stub.reset();
  stub.setScript([
    toolCallMessage("list_dir", { path: "src" }, "g4"),
    toolCallMessage("read_file", { path: "src/server.js" }, "g5"),
    chat("summarised"),
  ]);
  const page = await openStudio();
  await ask(page, PAGE_PROMPT);
  await paint(page, 4);
  const rows = stub.requests.at(-1).body.messages.filter((m) => m.role === "tool");
  assert.equal(rows.length, 2);
  assert.ok(rows[1].content.includes("http.createServer"), "the bridge is in front of the model");
  assert.ok(rows[1].content.includes("runAgentTurn"), rows[1].content.slice(0, 120));
  assert.ok(rows[0].content.split("\n").includes("validate.js"), rows[0].content);
});

test("§3: a follow-up question in the same tab still remembers the inspection", async () => {
  stub.reset();
  const page = await openStudio();
  await ask(page, "hello there");
  await answered(page, 1);
  stub.reset();
  stub.setScript([chat("port 3000, from process.env.PORT")]);
  await ask(page, "And which port?");
  await answered(page, 2);
  const roles = stub.requests[0].body.messages.map((m) => m.role);
  assert.deepEqual(roles, ["system", "user", "assistant", "user"]);
  assert.equal(stub.requests[0].body.messages[1].content, "hello there");
  assert.equal(boxes(page.doc).filter((b) => b.cls === "msg assistant").length, 2);
});

test("§3: Reset Session clears both the browser log and the server transcript", async () => {
  stub.reset();
  stub.setScript([chat("noted")]);
  const page = await openStudio();
  await ask(page, "remember this");
  await answered(page, 1);
  stub.reset();
  await page.doc.byId.get("resetBtn").dispatch("click");
  await until(() => page.doc.byId.get("log").children.length === 0, "the cleared log");
  stub.setScript([chat("blank slate")]);
  await ask(page, "what did I ask before?");
  await answered(page, 1);
  assert.deepEqual(stub.requests[0].body.messages.map((m) => m.role), ["system", "user"]);
  assert.equal(boxes(page.doc)[0].text, "what did I ask before?");
});

test("§3: a server-side failure shows up as a card, and the page keeps working after it", async () => {
  stub.reset();
  stub.setScript([{ __status: 429, __body: "rate limited" }]);
  const page = await openStudio();
  await ask(page, "go");
  await shown(page, "Error: HTTP 429: rate limited");
  assert.deepEqual(boxes(page.doc), [
    { cls: "msg user", text: "go" },
    { cls: "tool", text: "Error: HTTP 429: rate limited" },
  ]);
  stub.reset();
  stub.setScript([chat("recovered")]);
  await ask(page, "again");
  await answered(page, 1);
  assert.equal(boxes(page.doc).at(-1).text, "recovered");
});

test("the renamed audit script still runs from this sample", async () => {
  // package.json now calls it "audit", and the file it points at is unchanged from lesson 1.4.
  const pkg = JSON.parse(await readShipped("package.json"));
  assert.equal(pkg.scripts.audit, "node --env-file=.env src/structured_agent.js");
  const run = makeRunner(stub);
  const auditWs = await makeWorkspace();
  try {
    stub.reset();
    stub.setScript([
      toolCallMessage("list_dir", { path: "." }, "au1"),
      chat(JSON.stringify({
        projectName: "agent-c1-l5",
        runtime: "node",
        scripts: ["cli", "audit", "web"],
        findings: [{ severity: "low", summary: "Three surfaces share one agent core." }],
      })),
    ]);
    const { code, out } = await run(auditWs, "src/structured_agent.js");
    assert.equal(code, 0, out);
    assert.ok(out.includes("[Validation] Passed on attempt 1."), out.slice(-300));
    assert.ok(out.includes('"agent-c1-l5"'), out.slice(-500));
  } finally {
    await removeWorkspace(auditWs.root);
  }
});

test("the README only offers commands this sample actually defines", async () => {
  const readme = await readShipped("README.md");
  const pkg = JSON.parse(await readShipped("package.json"));
  const npmScripts = [...readme.matchAll(/npm run ([a-z-]+)/g)].map((m) => m[1]);
  assert.ok(npmScripts.includes("web"), readme);
  for (const name of npmScripts) assert.ok(pkg.scripts[name], `README offers npm run ${name}`);
  assert.ok(readme.includes("http://127.0.0.1:3000"), readme);
});

test("PIN: the page's §3 snippet still shows the 1.4 script name repo-audit", async () => {
  // Lesson 1.5 §3 tells the reader to add "web" to a scripts block that ships as "audit", so a
  // reader diffing package.json against the page finds a rename nobody mentioned.
  const pkg = JSON.parse(await readShipped("package.json"));
  assert.equal(pkg.scripts["repo-audit"], undefined);
  assert.equal(pkg.scripts.audit, "node --env-file=.env src/structured_agent.js");
});

test("PIN: the layout block is named local-agent and has no public/ comment mismatch", async () => {
  // The page's tree is rooted at local-agent/ and lists exactly what ships here - the folder name is
  // the only thing about it that belongs to an earlier lesson.
  const pkg = JSON.parse(await readShipped("package.json"));
  assert.equal(pkg.name, "agent-c1-l5");
  const readme = await readShipped("README.md");
  assert.ok(!readme.includes("local-agent"), "the README uses the real name");
});

test("PIN: the page's index.html snippet opens with a path comment the file does not have", async () => {
  // §2 prints `<!-- public/index.html -->` as the first line of the block; the shipped file starts
  // at the doctype, so a reader comparing them sees a one-line offset (and no breadcrumb).
  const html = await readShipped("public/index.html");
  assert.equal(html.startsWith("<!doctype html>"), true, html.slice(0, 40));
  assert.ok(!html.includes("<!-- public/index.html -->"));
});
