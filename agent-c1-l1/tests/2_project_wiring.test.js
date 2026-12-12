// tests/2_project_wiring.test.js  (Layer 3 + 4 — the real script, the real manifest)
// `npm start` is `node --env-file=.env src/llm.js`. These tests run that child process
// against the stub provider and then check the surrounding claims the lesson makes: the
// zero-dependency manifest, the three environment variables, and the gitignore promise.
import test, { before, after } from "node:test";
import assert from "node:assert/strict";
import { makeWorkspace, removeWorkspace, readShipped } from "./helpers/workspace.js";
import { startStubLLM, chat } from "./helpers/stub_llm.js";
import { makeRunner } from "./helpers/run.js";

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

const REFUSAL = "I cannot see your local files.";

test("npm start equivalent prints the reply and exits cleanly", async () => {
  stub.setScript([chat(REFUSAL)]);
  const { code, out, errOut } = await run(ws, "src/llm.js");
  assert.equal(errOut, "");
  assert.equal(code, 0, `the one-shot script should exit on its own; out=${out}`);
  assert.ok(out.includes("LLM Reply:"), out);
  assert.ok(out.includes(REFUSAL), out);
});

test("PIN: the header and the reply are printed as one console.log, so the text follows a blank line", async () => {
  stub.setScript([chat(REFUSAL)]);
  const { lines } = await run(ws, "src/llm.js");
  const at = lines.findIndex((l) => l.startsWith("LLM Reply:"));
  assert.ok(at > 0, `no header in ${JSON.stringify(lines)}`);
  assert.equal(lines[at], "LLM Reply:");
  assert.equal(lines[at + 1], ` ${REFUSAL}`, "console.log joins the two arguments with a space");
});

test("a provider outage ends the run with a non-zero exit", async () => {
  stub.setScript([{ __status: 503, __body: "no capacity" }]);
  const { code, errOut } = await run(ws, "src/llm.js");
  assert.equal(code, 1);
  assert.match(errOut, /HTTP 503: no capacity/);
});

test("PIN: lesson 1.1 has no catch, so the failure surfaces as an unhandled rejection", async () => {
  // main().catch(...) and "CLI Error:" only arrive in lesson 1.2; today the raw stack is
  // what the terminal shows, which is part of why the next lesson wraps the loop.
  stub.setScript([{ __status: 500, __body: "provider down" }]);
  const { errOut } = await run(ws, "src/llm.js");
  assert.match(errOut, /UnhandledPromiseRejection|ERR_UNHANDLED_REJECTION|Error: HTTP 500/);
  assert.ok(!errOut.includes("CLI Error:"), "that prefix belongs to lesson 1.2");
});

test("PIN: with LLM_BASE_URL missing the client builds undefined/chat/completions", async () => {
  const { code, errOut } = await run(ws, "src/llm.js", { unset: ["LLM_BASE_URL"] });
  assert.equal(code, 1);
  assert.match(errOut, /Failed to parse URL|Invalid URL|undefined\/chat\/completions/);
});

test("PIN: with LLM_MODEL missing the JSON body simply drops the model key", async () => {
  stub.reset();
  stub.setScript([chat("answered")]);
  await run(ws, "src/llm.js", { unset: ["LLM_MODEL"] });
  assert.equal(stub.requests.length, 1, "the request still went out");
  assert.ok(!("model" in stub.requests[0].body), JSON.stringify(stub.requests[0].body));
});

test("package.json wires npm start to the shipped client", async () => {
  const pkg = JSON.parse(await readShipped("package.json"));
  assert.equal(pkg.scripts.start, "node --env-file=.env src/llm.js");
  assert.equal(pkg.name, "agent-c1-l1");
});

test("the project is ESM, Node 22+ and genuinely dependency-free", async () => {
  const pkg = JSON.parse(await readShipped("package.json"));
  assert.equal(pkg.type, "module");
  assert.equal(pkg.engines.node, ">=22.0.0");
  assert.equal(pkg.dependencies, undefined, "the zero-npm-dependency claim has to stay true");
  assert.equal(pkg.devDependencies, undefined);
});

test("the client imports nothing beyond the Node globals it relies on", async () => {
  const src = await readShipped("src/llm.js");
  assert.ok(!/^\s*import\s/m.test(src), "no import statements: fetch is global in Node 22");
  assert.ok(!/require\(/.test(src));
});

test(".env.example offers exactly the three variables the client reads", async () => {
  const lines = (await readShipped(".env.example"))
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l && !l.startsWith("#"))
    .map((l) => l.split("=")[0]);
  assert.deepEqual([...new Set(lines)].sort(), ["LLM_API_KEY", "LLM_BASE_URL", "LLM_MODEL"]);
});

test("the documented Gemini base URL is the OpenAI-compatible one", async () => {
  const env = await readShipped(".env.example");
  const gemini = env.match(/^LLM_BASE_URL=(\S+)/m)[1];
  assert.equal(gemini, "https://generativelanguage.googleapis.com/v1beta/openai");
  // src/llm.js appends /chat/completions, so the value must not carry a trailing slash.
  assert.ok(!gemini.endsWith("/"), "the template concatenates `${BASE_URL}/chat/completions`");
});

test(".gitignore hides the real .env but keeps the template", async () => {
  const ignore = (await readShipped(".gitignore")).split(/\r?\n/);
  assert.ok(ignore.includes(".env"), ignore.join("|"));
  assert.ok(ignore.includes(".env.*"), "the wildcard must not be needed for .env alone");
  assert.ok(ignore.includes("node_modules/"));
});

test("README and lesson page agree on how the sample is started", async () => {
  const readme = await readShipped("README.md");
  assert.ok(readme.includes("npm start"), readme);
  assert.ok(readme.includes("node --env-file=.env src/llm.js"));
  assert.ok(readme.includes("cp .env.example .env"));
});

test("the shipped client is the lesson listing, line for line", async () => {
  // Copied verbatim from agent_class1/lesson1_1/lesson_page.md §2. If either side moves,
  // this fails, which is the point: the page teaches exactly this file.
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

const reply = await callLLM([
  { role: "user", content: "What files are in my workspace right now, and what is my exact local time?" },
]);
console.log("\\nLLM Reply:\\n", reply);
`;
  const src = (await readShipped("src/llm.js")).replace(/\r\n/g, "\n");
  assert.equal(src, listing);
});
