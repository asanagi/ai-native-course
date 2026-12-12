// tests/1_module_contract.test.js  (Layer 2 — what lesson 1.2 changed in src/llm.js)
// The delta is tiny and specific: the top-level demo call at the bottom of lesson 1.1 is
// removed so the file can be imported by src/cli.js. Everything else must still hold.
import test, { after } from "node:test";
import assert from "node:assert/strict";
import { startStubLLM, chat } from "./helpers/stub_llm.js";
import { readShipped } from "./helpers/workspace.js";

const stub = await startStubLLM();
after(() => stub.close());

process.env.LLM_BASE_URL = stub.baseUrl;
process.env.LLM_API_KEY = "sk-test-123";
process.env.LLM_MODEL = "stub-chat";

stub.setScript(() => chat("quiet answer"));
const printed = [];
const realLog = console.log;
console.log = (...args) => printed.push(args);
const realError = console.error;
console.error = (...args) => printed.push(args);
const llm = await import("../src/llm.js");
console.log = realLog;
console.error = realError;

test("importing the client sends nothing — lesson 1.1's demo run is gone", () => {
  assert.equal(stub.requests.length, 0, "the module is a library now, not a script");
});

test("importing the client prints nothing either", () => {
  assert.deepEqual(printed, []);
});

test("callLLM is the only thing the module exports", () => {
  assert.deepEqual(Object.keys(llm), ["callLLM"]);
});

test("the wire contract from lesson 1.1 is untouched", async () => {
  await llm.callLLM([{ role: "user", content: "hi" }]);
  const req = stub.requests.at(-1);
  assert.equal(req.url, "/chat/completions");
  assert.equal(req.method, "POST");
  assert.deepEqual(Object.keys(req.body), ["model", "messages"]);
  assert.equal(req.headers.authorization, "Bearer sk-test-123");
});

test("callLLM still resolves to the assistant content string", async () => {
  stub.setScript([chat("turn two reply")]);
  assert.equal(await llm.callLLM([{ role: "user", content: "q" }]), "turn two reply");
});

test("a failing answer still throws HTTP <status>: <body text>", async () => {
  stub.setScript([{ __status: 401, __body: "bad key" }]);
  await assert.rejects(
    () => llm.callLLM([{ role: "user", content: "q" }]),
    (err) => {
      assert.equal(err.message, "HTTP 401: bad key");
      return true;
    }
  );
});

test("the shipped client is the lesson listing, line for line", async () => {
  // Copied verbatim from agent_class1/lesson1_2/lesson_page.md §1 - the page tells the
  // reader to delete the bottom of lesson 1.1's file, and this proves they'd end up here.
  const listing = `// src/llm.js
const BASE_URL = process.env.LLM_BASE_URL;
const API_KEY = process.env.LLM_API_KEY;
const MODEL = process.env.LLM_MODEL;

export async function callLLM(messages) {
  const res = await fetch(\`\${BASE_URL}/chat/completions\`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: \`Bearer \${API_KEY}\`,
    },
    body: JSON.stringify({ model: MODEL, messages }),
  });
  if (!res.ok) throw new Error(\`HTTP \${res.status}: \${await res.text()}\`);
  const data = await res.json();
  return data.choices[0].message.content;
}
`;
  assert.equal((await readShipped("src/llm.js")).replace(/\r\n/g, "\n"), listing);
});

test("PIN: npm start disappears, although the page's package.json still shows it", async () => {
  // lesson_page.md §1 keeps "start" next to the new "cli" entry. The sample dropped it, so
  // lesson 1.1's command no longer runs inside agent-c1-l2 - src/llm.js has no demo call
  // to run and npm would fail with "missing script: start".
  const pkg = JSON.parse(await readShipped("package.json"));
  assert.deepEqual(Object.keys(pkg.scripts), ["cli"]);
  assert.equal(pkg.scripts.cli, "node --env-file=.env src/cli.js");
});
