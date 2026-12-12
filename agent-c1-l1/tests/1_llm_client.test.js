// tests/1_llm_client.test.js  (Layer 2 — the shipped src/llm.js against a local stub)
// Lesson 1.1's whole claim is that this file is a *client*, not an agent: one POST, one
// string back, no memory and no tools. Every assertion below is made against the bytes the
// real module put on the wire, captured by tests/helpers/stub_llm.js.
import test, { after } from "node:test";
import assert from "node:assert/strict";
import { startStubLLM, chat } from "./helpers/stub_llm.js";

// The lesson's own demo question, verbatim from src/llm.js and lesson_page.md §2.
const DEMO_QUESTION =
  "What files are in my workspace right now, and what is my exact local time?";
const REFUSAL =
  "I don't have access to your local filesystem or your system clock. I can only generate text from the messages you send me.";

const stub = await startStubLLM();
after(() => stub.close());

// src/llm.js resolves BASE_URL / API_KEY / MODEL at module load, so the environment has to
// be in place BEFORE the import. The import is also the demo run: the module calls the
// model at the top level, which is exactly what `npm start` does.
process.env.LLM_BASE_URL = stub.baseUrl;
process.env.LLM_API_KEY = "sk-test-123";
process.env.LLM_MODEL = "stub-chat";

stub.setScript([chat(REFUSAL)]);
const printed = [];
const realLog = console.log;
console.log = (...args) => printed.push(args);
const { callLLM } = await import("../src/llm.js");
console.log = realLog;

test("importing the module runs the lesson's one-shot demo", () => {
  assert.equal(stub.requests.length, 1, "the top-level call is the whole of lesson 1.1");
  assert.deepEqual(stub.requests[0].body.messages, [{ role: "user", content: DEMO_QUESTION }]);
});

test("the demo prints the reply under an LLM Reply header", () => {
  assert.deepEqual(printed, [["\nLLM Reply:\n", REFUSAL]]);
});

test("it posts to <LLM_BASE_URL>/chat/completions", () => {
  assert.equal(stub.requests[0].url, "/chat/completions");
  assert.equal(stub.requests[0].method, "POST");
});

test("the key travels as a bearer token with a JSON content type", () => {
  const headers = stub.requests[0].headers;
  assert.equal(headers.authorization, "Bearer sk-test-123");
  assert.equal(headers["content-type"], "application/json");
});

test("the model name comes straight from LLM_MODEL", () => {
  assert.equal(stub.requests[0].body.model, "stub-chat");
});

test("the body is exactly {model, messages} — this is why an LLM is not an agent", () => {
  // No tools, no tool_choice, no stream, no temperature: the client offers the model no
  // hands and no way to keep going, so it can only guess about the workspace.
  assert.deepEqual(Object.keys(stub.requests[0].body), ["model", "messages"]);
});

test("messages are forwarded verbatim, system prompt included", async () => {
  stub.setScript([chat("ok")]);
  const sent = [
    { role: "system", content: "be brief" },
    { role: "user", content: "hi" },
  ];
  await callLLM(sent);
  const body = stub.requests.at(-1).body;
  assert.deepEqual(body.messages, sent);
});

test("callLLM resolves only choices[0].message.content", async () => {
  stub.setScript([chat("second reply")]);
  const reply = await callLLM([{ role: "user", content: "q" }]);
  assert.equal(reply, "second reply");
  assert.equal(typeof reply, "string");
});

test("each call is a separate stateless request — nothing remembers the last turn", async () => {
  stub.setScript([chat("a1"), chat("a2")]);
  const before = stub.requests.length;
  await callLLM([{ role: "user", content: "first question" }]);
  const second = await callLLM([{ role: "user", content: "second question" }]);
  assert.equal(stub.requests.length, before + 2);
  assert.equal(second, "a2");
  // The follow-up arrives with one message: the model never sees the reply it just gave.
  assert.deepEqual(stub.requests.at(-1).body.messages, [{ role: "user", content: "second question" }]);
});

test("a non-2xx answer throws HTTP <status>: <body text>", async () => {
  stub.setScript([{ __status: 429, __body: "rate limited" }]);
  await assert.rejects(
    () => callLLM([{ role: "user", content: "q" }]),
    (err) => {
      assert.equal(err.message, "HTTP 429: rate limited");
      return true;
    }
  );
});

test("PIN: a success payload without choices throws a bare TypeError", async () => {
  // The client indexes data.choices[0].message.content with no guard, so a provider that
  // answers 200 with an unexpected shape fails as "Cannot read properties of undefined".
  stub.setScript([{ __raw: { result: "no choices here" } }]);
  await assert.rejects(
    () => callLLM([{ role: "user", content: "q" }]),
    (err) => {
      assert.equal(err.constructor, TypeError);
      return true;
    }
  );
});

test("PIN: an empty choices array fails the same way", async () => {
  stub.setScript([{ __raw: { choices: [] } }]);
  await assert.rejects(() => callLLM([{ role: "user", content: "q" }]), TypeError);
});

test("PIN: a null content is returned as-is, so the demo would print null", async () => {
  stub.setScript([{ __raw: { choices: [{ message: { role: "assistant", content: null } }] } }]);
  assert.equal(await callLLM([{ role: "user", content: "q" }]), null);
});

test("PIN: the three settings are snapshotted at import, so changing env later does nothing", async () => {
  const calls = stub.requests.length;
  process.env.LLM_BASE_URL = "http://127.0.0.1:1";
  process.env.LLM_MODEL = "swapped-at-runtime";
  stub.setScript([chat("still the stub")]);
  const reply = await callLLM([{ role: "user", content: "q" }]);
  assert.equal(reply, "still the stub", "the request still reached the stub");
  assert.equal(stub.requests.at(-1).body.model, "stub-chat");
  assert.equal(stub.requests.length, calls + 1);
  process.env.LLM_BASE_URL = stub.baseUrl;
});
