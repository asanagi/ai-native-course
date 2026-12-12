// tests/4_transcript_golden.test.js  (Layer 4 — lesson 1.2 §3 replayed verbatim)
// Everything typed and printed below is copied character for character out of
// agent_class1/lesson1_2/lesson_page.md. Running the shipped src/cli.js against the stub with
// those exact replies shows which lines of the walkthrough are real and which two are the
// page's own hand-edited summary.
import test, { before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";
import { makeWorkspace, removeWorkspace, readShipped, PKG_ROOT } from "./helpers/workspace.js";
import { startStubLLM, chat } from "./helpers/stub_llm.js";
import { makeRunner } from "./helpers/run.js";

const Q1 = "How should I structure a local file analyzer in Node 22?";
const A1 = "Use node:fs/promises with readdir({ withFileTypes: true }) to walk directories recursively.";
const Q2 = "How do I skip node_modules?";
const A2 = "In your Node 22 directory walker, filter out entries where entry.name === \"node_modules\" before recursing.";
const SYSTEM_CONTENT =
  "You are a sharp, concise Node.js engineering assistant running in a developer terminal. Keep answers practical and direct.";

// The page's own preview rule, so we can ask what its listing would really have printed.
const cut = (t) => (t.length > 56 ? t.slice(0, 56) + "..." : t);

const stub = await startStubLLM();
const runCli = makeRunner(stub, { waitForPrompt: true });
let ws;
let session;

before(async () => {
  ws = await makeWorkspace();
  stub.setScript([chat(A1), chat(A2)]);
  session = await runCli(ws, "src/cli.js", { inputs: [Q1, Q2, "/history", "/exit"] });
});
after(async () => {
  await removeWorkspace(ws.root);
  await stub.close();
});

test("the page's session exits clean with nothing on stderr", () => {
  assert.equal(session.code, 0);
  assert.equal(session.errOut, "");
});

test("everything the program itself prints matches the page, byte for byte", () => {
  // The page shows "You > <question>" lines, but the question text is echoed by the terminal,
  // not written by the CLI. Splitting the captured stdout on the prompt leaves exactly the
  // program's own output, which is what a viewer of §3 sees between the two prompts.
  const segments = session.out.replace(/\r\n/g, "\n").split("You > ");
  assert.equal(segments.length, 5, "one prompt per input, /exit included");
  // Each prompt is "\nYou > ", so its leading newline stays at the end of the previous segment.
  assert.equal(segments[0], "Local CLI Agent ready. Commands: /history, /clear, /exit\n\n\n");
  assert.equal(segments[1], `\nAgent > ${A1}\n\n`);
  assert.equal(segments[2], `\nAgent > ${A2}\n\n`);
  assert.equal(segments[3], "Messages in context: 5 (including system prompt)\n\n");
  assert.equal(segments[4], "", "/exit breaks the loop without printing anything");
});

test("the agent answer is printed whole; the page's trailing ellipsis is prose, not code", () => {
  // Page line 188 ends with "recursively..." - the CLI has no truncation on the reply path.
  assert.ok(session.lines.includes(`Agent > ${A1}`), JSON.stringify(session.lines));
  assert.ok(!session.out.includes("recursively..."), session.out);
});

test("the typed question never appears in the program's output", () => {
  // Worth knowing before you try to scrape a session log: only "You > " is the CLI's own text.
  assert.ok(!session.out.includes(Q1), session.out);
  assert.ok(!session.out.includes(Q2));
});

test("the follow-up request carries all four prior messages, the point of §3", () => {
  assert.equal(stub.requests.length, 2);
  const second = stub.requests[1].body.messages;
  assert.equal(second.length, 4);
  assert.deepEqual(second.map((m) => m.role), ["system", "user", "assistant", "user"]);
});

test("PIN: /history ships a count, not the page's indexed listing", async () => {
  // Page §2 and §3 both show a header plus five "  [i] role: text" rows. The shipped branch is
  // a single console.log, so a reader following the page gets output the sample never produces.
  const shipped = (await readShipped("src/cli.js")).replace(/\r\n/g, "\n");
  assert.ok(
    shipped.includes("console.log(`Messages in context: ${messages.length} (including system prompt)`);"),
    shipped
  );
  assert.ok(!shipped.includes("Messages in context ("), "no parenthesised header form");
  assert.ok(!shipped.includes("slice(0, 56)"), "no 56-char preview rule in the sample");
  assert.ok(!session.lines.some((l) => /^\s+\[\d+\] (system|user|assistant):/.test(l)), session.out);
});

test("PIN: two rows of the page's own listing contradict its own code", () => {
  // Applying the page's rule to the page's own transcript gives these five rows...
  const rows = [SYSTEM_CONTENT, Q1, A1, Q2, A2].map((t, i) => {
    const role = ["system", "user", "assistant", "user", "assistant"][i];
    return `  [${i}] ${role}: ${cut(t)}`;
  });
  // ...and the page prints a shorter system line and a paraphrased answer for turn 2.
  assert.equal(rows[0], "  [0] system: You are a sharp, concise Node.js engineering assistant r...");
  assert.equal(rows[4], "  [4] assistant: In your Node 22 directory walker, filter out entries whe...");
  const pageRows = [
    "  [0] system: You are a sharp, concise Node.js engineering assistant.",
    `  [1] user: ${cut(Q1)}`,
    `  [2] assistant: ${cut(A1)}`,
    `  [3] user: ${cut(Q2)}`,
    "  [4] assistant: In your Node 22 directory walker, skip entries where ent...",
  ];
  assert.deepEqual(
    pageRows.filter((row, i) => row !== rows[i]),
    [pageRows[0], pageRows[4]]
  );
});

test("the file layout on the page is exactly what ships", async () => {
  // local-agent/ -> package.json, .env, .gitignore, src/llm.js, src/cli.js - and nothing else
  // in src/, so the reader's folder never grows a surprise third file.
  assert.deepEqual((await fs.readdir(path.join(PKG_ROOT, "src"))).sort(), ["cli.js", "llm.js"]);
  const root = await fs.readdir(PKG_ROOT);
  for (const name of ["package.json", ".env.example", ".gitignore"]) {
    assert.ok(root.includes(name), name);
  }
});
