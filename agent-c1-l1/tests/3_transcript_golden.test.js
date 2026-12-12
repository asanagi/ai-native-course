// tests/3_transcript_golden.test.js  (Layer 4 — lesson 1.1 §3 "Run and Observe" replayed)
// The page shows one command and one output block. This file runs the shipped script the
// same way `npm start` does and proves each sentence of the walkthrough's conclusion:
// the transport is provider-neutral, and the model gets neither hands nor memory.
import test, { before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";
import { makeWorkspace, removeWorkspace, readShipped, PKG_ROOT } from "./helpers/workspace.js";
import { startStubLLM, chat } from "./helpers/stub_llm.js";
import { makeRunner } from "./helpers/run.js";

const QUESTION =
  "What files are in my workspace right now, and what is my exact local time?";
const REFUSAL =
  "I don't have access to your local filesystem or your system clock. I can only generate text from the messages you send me.";

const stub = await startStubLLM();
const run = makeRunner(stub);
let ws;

before(async () => {
  ws = await makeWorkspace();
});
after(async () => {
  await removeWorkspace(ws.root);
  await stub.close();
});

test("step 3: npm start prints exactly the page's output block", async () => {
  stub.setScript([chat(REFUSAL)]);
  const { out } = await run(ws, "src/llm.js");
  const expected = `\nLLM Reply:\n ${REFUSAL}\n`;
  assert.equal(out.replace(/\r\n/g, "\n"), expected);
});

test("step 3: the question on screen is the question that goes on the wire", async () => {
  stub.setScript([chat(REFUSAL)]);
  await run(ws, "src/llm.js");
  assert.equal(stub.requests.at(-1).body.messages.length, 1);
  assert.equal(stub.requests.at(-1).body.messages[0].content, QUESTION);
});

test("the client speaks plain OpenAI-compatible JSON, not a vendor dialect", async () => {
  // Nothing in the request is Gemini- or OpenAI-specific: no x-goog-api-key, no SDK
  // user-agent, no vendor path. Swapping LLM_BASE_URL is all a provider change takes,
  // which is the page's "works across Gemini, OpenAI, or local Ollama" claim.
  stub.setScript([chat(REFUSAL)]);
  await run(ws, "src/llm.js");
  const req = stub.requests.at(-1);
  assert.equal(req.headers["content-type"], "application/json");
  assert.match(req.headers.authorization, /^Bearer /);
  assert.ok(
    !Object.keys(req.headers).some((h) => h.startsWith("x-goog") || h === "x-api-key"),
    Object.keys(req.headers).join(",")
  );
  assert.deepEqual(Object.keys(req.body).sort(), ["messages", "model"]);
});

test("no tools are offered, so the model really cannot inspect the workspace", async () => {
  stub.setScript([chat(REFUSAL)]);
  await run(ws, "src/llm.js");
  const body = stub.requests.at(-1).body;
  assert.equal(body.tools, undefined);
  assert.equal(body.tool_choice, undefined);
  assert.equal(body.functions, undefined);
});

test("running it twice remembers nothing, which is the lesson's other half", async () => {
  stub.reset();
  stub.setScript([chat("answer one"), chat("answer two")]);
  await run(ws, "src/llm.js");
  await run(ws, "src/llm.js");
  const second = stub.requests.at(-1).body.messages;
  assert.equal(stub.requests.length, 2, "one request per process, no retry loop");
  assert.equal(second.length, 1, "the first run's reply is nowhere in the second request");
  assert.ok(
    !JSON.stringify(second).includes("answer one"),
    "nothing carries the previous turn over"
  );
});

test("PIN: the client trusts the reply completely, so a hallucinated file list prints as fact", async () => {
  // There is no validation between the provider and the terminal. A model that claims it
  // listed your directory would be believed, which is precisely why lesson 1.3 adds tools.
  const madeUp = "Your src/ folder contains agent.js, cli.js and tools.js.";
  stub.setScript([chat(madeUp)]);
  const { out, code } = await run(ws, "src/llm.js");
  assert.equal(code, 0);
  assert.ok(out.includes(madeUp), out);
  await assert.rejects(() => fs.stat(ws.file("src", "tools.js")), { code: "ENOENT" });
});

test("PIN: the page's file layout shows .env, but the sample ships only the template", async () => {
  // lesson_page.md §"Sample Code & File Layout" lists .env; the repository can only ever
  // carry .env.example, and the README's `cp .env.example .env` is what creates the rest.
  await assert.rejects(() => fs.stat(path.join(PKG_ROOT, ".env")), { code: "ENOENT" });
  const template = await readShipped(".env.example");
  assert.match(template, /^LLM_API_KEY=your_api_key_here$/m, "the committed key is a placeholder");
});
