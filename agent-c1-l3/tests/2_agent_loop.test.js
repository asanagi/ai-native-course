// tests/2_agent_loop.test.js  (Layer 2 — src/agent.js + src/llm.js against the stub provider)
// The lesson's claim is that the loop, not the model, owns execution: callLLM now returns a
// message object and offers tools, and runAgentTurn() keeps feeding observations back until a
// text answer arrives or maxSteps runs out.
import test, { after } from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { makeWorkspace, removeWorkspace, readShipped } from "./helpers/workspace.js";
import { startStubLLM, chat, toolCallMessage, toolCallsMessage } from "./helpers/stub_llm.js";

const stub = await startStubLLM();
process.env.LLM_BASE_URL = stub.baseUrl;
process.env.LLM_API_KEY = "sk-test-123";
process.env.LLM_MODEL = "stub-chat";

const roots = [];
async function loadLoop(files = {}) {
  const ws = await makeWorkspace(files);
  roots.push(ws.root);
  // src/tools.js freezes process.cwd(), so the fixture must be current before the import.
  process.chdir(ws.root);
  const tag = `?ws=${roots.length}`;
  const [agent, llm, toolsMod] = await Promise.all([
    import(pathToFileURL(ws.file("src", "agent.js")).href + tag),
    import(pathToFileURL(ws.file("src", "llm.js")).href + tag),
    import(pathToFileURL(ws.file("src", "tools.js")).href + tag),
  ]);
  process.chdir(path.dirname(ws.root));
  return { ws, agent, llm, toolsMod };
}

after(async () => {
  for (const root of roots) await removeWorkspace(root);
  // Without this the listening stub keeps the test process alive forever.
  await stub.close();
});

const SYSTEM = { role: "system", content: "Use your tools instead of guessing." };
const start = (text) => [SYSTEM, { role: "user", content: text }];

test("the shipped llm.js is the page's §2 listing, line for line", async () => {
  const listing = `// src/llm.js
const BASE_URL = process.env.LLM_BASE_URL;
const API_KEY = process.env.LLM_API_KEY;
const MODEL = process.env.LLM_MODEL;

export async function callLLM(messages, tools = []) {
  const res = await fetch(\`\${BASE_URL}/chat/completions\`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: \`Bearer \${API_KEY}\`,
    },
    body: JSON.stringify({
      model: MODEL,
      messages,
      ...(tools.length > 0 ? { tools } : {}),
    }),
  });
  if (!res.ok) throw new Error(\`HTTP \${res.status}: \${await res.text()}\`);
  const data = await res.json();
  return data.choices[0].message;
}
`;
  assert.equal((await readShipped("src/llm.js")).replace(/\r\n/g, "\n"), listing);
});

test("the shipped agent.js is the page's §3 listing, line for line", async () => {
  const listing = `// src/agent.js
import { callLLM } from "./llm.js";
import { TOOL_DEFINITIONS, executeTool } from "./tools.js";

export async function runAgentTurn({
  messages,
  tools = TOOL_DEFINITIONS,
  maxSteps = 8,
  onEvent,
}) {
  for (let step = 1; step <= maxSteps; step++) {
    onEvent?.({ type: "step_start", step, maxSteps });

    const assistantMsg = await callLLM(messages, tools);
    messages.push(assistantMsg);

    if (!assistantMsg.tool_calls || assistantMsg.tool_calls.length === 0) {
      onEvent?.({ type: "done", step, content: assistantMsg.content || "" });
      return assistantMsg.content || "";
    }

    for (const call of assistantMsg.tool_calls) {
      const name = call.function.name;
      const args = call.function.arguments || "{}";
      onEvent?.({ type: "tool_start", step, name, args });

      const output = await executeTool(name, args);
      onEvent?.({ type: "tool_end", step, name, output });

      messages.push({
        role: "tool",
        tool_call_id: call.id,
        content: output,
      });
    }
  }

  throw new Error(\`Agent reached maxSteps (\${maxSteps}) without a final answer.\`);
}
`;
  assert.equal((await readShipped("src/agent.js")).replace(/\r\n/g, "\n"), listing);
});

test("with no tools offered the wire contract is still lesson 1.2's", async () => {
  const { llm } = await loadLoop();
  stub.setScript([chat("plain")]);
  await llm.callLLM(start("q"));
  assert.deepEqual(Object.keys(stub.requests.at(-1).body), ["model", "messages"]);
});

test("the tools spread only appears when the caller passes a non-empty array", async () => {
  const { llm, toolsMod } = await loadLoop();
  stub.setScript([chat("plain")]);
  await llm.callLLM(start("q"), toolsMod.TOOL_DEFINITIONS);
  const req = stub.requests.at(-1);
  assert.deepEqual(Object.keys(req.body), ["model", "messages", "tools"]);
  assert.deepEqual(req.body.tools, toolsMod.TOOL_DEFINITIONS);
  // An empty array is treated like no tools at all, which is what the ternary buys.
  stub.setScript([chat("plain")]);
  await llm.callLLM(start("q"), []);
  assert.equal("tools" in stub.requests.at(-1).body, false);
});

test("callLLM now resolves to the whole assistant message, not its text", async () => {
  const { llm } = await loadLoop();
  stub.setScript([toolCallMessage("get_local_time", {})]);
  const msg = await llm.callLLM(start("q"), []);
  assert.equal(msg.role, "assistant");
  assert.equal(msg.content, null);
  assert.equal(msg.tool_calls[0].function.name, "get_local_time");
});

test("a text answer is one request and one appended assistant message", async () => {
  const { agent } = await loadLoop();
  stub.reset();
  stub.setScript([chat("The answer is 42.")]);
  const messages = start("what is the answer?");
  const reply = await agent.runAgentTurn({ messages });
  assert.equal(reply, "The answer is 42.");
  assert.equal(stub.requests.length, 1);
  assert.deepEqual(messages.map((m) => m.role), ["system", "user", "assistant"]);
});

test("an empty tool_calls array is treated as a final answer", async () => {
  const { agent } = await loadLoop();
  stub.reset();
  stub.setScript([{ role: "assistant", content: "done", tool_calls: [] }]);
  const messages = start("q");
  assert.equal(await agent.runAgentTurn({ messages }), "done");
  assert.equal(stub.requests.length, 1);
});

test("PIN: a null-content finish yields an empty string, which the CLI prints as a blank reply", async () => {
  const { agent } = await loadLoop();
  stub.setScript([{ role: "assistant", content: null }]);
  assert.equal(await agent.runAgentTurn({ messages: start("q") }), "");
});

test("the loop hands every offered tool to the model by default", async () => {
  const { agent, toolsMod } = await loadLoop();
  stub.reset();
  stub.setScript([chat("ok")]);
  await agent.runAgentTurn({ messages: start("q") });
  assert.deepEqual(stub.requests[0].body.tools, toolsMod.TOOL_DEFINITIONS);
  // Passing tools: [] genuinely suppresses them, it is not just a default.
  stub.reset();
  stub.setScript([chat("ok")]);
  await agent.runAgentTurn({ messages: start("q"), tools: [] });
  assert.equal("tools" in stub.requests[0].body, false);
});

test("one tool call means two requests and a role:tool message keyed by tool_call_id", async () => {
  const { agent } = await loadLoop({ "notes.md": "the secret recipe\n" });
  stub.reset();
  stub.setScript([
    toolCallMessage("read_file", { path: "notes.md" }, "call_abc"),
    chat("It says the secret recipe."),
  ]);
  const messages = start("what is in notes.md?");
  const reply = await agent.runAgentTurn({ messages });
  assert.equal(reply, "It says the secret recipe.");
  assert.equal(stub.requests.length, 2);
  assert.deepEqual(messages.map((m) => m.role), ["system", "user", "assistant", "tool", "assistant"]);
  const toolMsg = messages[3];
  assert.equal(toolMsg.tool_call_id, "call_abc");
  assert.equal(toolMsg.content, "the secret recipe\n");
  // The second request is what actually grounds the answer.
  assert.deepEqual(stub.requests[1].body.messages.map((m) => m.role), [
    "system", "user", "assistant", "tool",
  ]);
  assert.ok(JSON.stringify(stub.requests[1].body.messages).includes("the secret recipe"));
});

test("three tool calls in one step run in request order, one observation each", async () => {
  const { agent } = await loadLoop({ "notes.md": "safe\n", "src/app.js": "// app\n" });
  stub.setScript([
    toolCallsMessage([
      ["list_dir", { path: "src" }],
      ["read_file", { path: "notes.md" }],
      ["get_local_time", {}],
    ]),
    chat("all checked"),
  ]);
  const messages = start("what files are in src, what does notes.md say, and what time is it?");
  await agent.runAgentTurn({ messages });
  const calls = messages[2].tool_calls.map((c) => c.function.name);
  assert.deepEqual(calls, ["list_dir", "read_file", "get_local_time"]);
  const observations = messages.slice(3, 6);
  assert.deepEqual(observations.map((m) => m.role), ["tool", "tool", "tool"]);
  assert.equal(observations[0].content, "agent.js\napp.js\ncli.js\nllm.js\ntools.js");
  assert.equal(observations[1].content, "safe\n");
  assert.match(observations[2].content, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
  assert.deepEqual(
    observations.map((m) => m.tool_call_id),
    messages[2].tool_calls.map((c) => c.id)
  );
});

test("onEvent reports the full lifecycle the CLI and the web server both render", async () => {
  const { agent } = await loadLoop({ "notes.md": "safe\n" });
  stub.setScript([toolCallMessage("read_file", { path: "notes.md" }), chat("done")]);
  const events = [];
  await agent.runAgentTurn({ messages: start("q"), onEvent: (e) => events.push(e) });
  assert.deepEqual(events.map((e) => e.type), [
    "step_start", "tool_start", "tool_end", "step_start", "done",
  ]);
  assert.deepEqual(events.map((e) => e.step), [1, 1, 1, 2, 2]);
  assert.equal(events[1].name, "read_file");
  assert.equal(events[1].args, '{"path":"notes.md"}');
  assert.equal(events[2].output, "safe\n");
  // step_start is the only event that carries the budget; done reports the final text.
  assert.deepEqual(events[0], { type: "step_start", step: 1, maxSteps: 8 });
  assert.deepEqual(Object.keys(events[4]).sort(), ["content", "step", "type"]);
  assert.deepEqual({ type: events[4].type, content: events[4].content, step: events[4].step }, {
    type: "done", content: "done", step: 2,
  });
});

test("a turn with no onEvent callback still works, which is what lesson 1.4 relies on", async () => {
  const { agent } = await loadLoop();
  stub.setScript([chat("quiet")]);
  assert.equal(await agent.runAgentTurn({ messages: start("q") }), "quiet");
});

test("maxSteps bounds the loop, and the budget is what the error says", async () => {
  const { agent } = await loadLoop({ "notes.md": "safe\n" });
  stub.reset();
  stub.setScript(() => toolCallMessage("read_file", { path: "notes.md" }));
  await assert.rejects(
    () => agent.runAgentTurn({ messages: start("q"), maxSteps: 3 }),
    /^Error: Agent reached maxSteps \(3\) without a final answer\.$/
  );
  assert.equal(stub.requests.length, 3, "one call per step, no extra request after the budget");
});

test("PIN: the step that busts the budget still executes its tools", async () => {
  // The throw happens after the inner for loop, so the last observations are real work that no
  // model call will ever read - a cost the page's "loops up to maxSteps" phrasing glosses over.
  const { agent } = await loadLoop({ "notes.md": "safe\n" });
  stub.setScript(() => toolCallMessage("read_file", { path: "notes.md" }));
  const messages = start("q");
  await assert.rejects(() => agent.runAgentTurn({ messages, maxSteps: 2 }));
  assert.deepEqual(messages.map((m) => m.role), [
    "system", "user", "assistant", "tool", "assistant", "tool",
  ]);
});

test("a provider failure inside a step rejects the turn instead of retrying", async () => {
  const { agent } = await loadLoop();
  stub.reset();
  stub.setScript([{ __status: 500, __body: "upstream exploded" }]);
  await assert.rejects(
    () => agent.runAgentTurn({ messages: start("q") }),
    /^Error: HTTP 500: upstream exploded$/
  );
  assert.equal(stub.requests.length, 1, "there is no retry loop until lesson 1.4");
});

test("the loop mutates the caller's array in place, so cli.js keeps the transcript", async () => {
  const { agent } = await loadLoop();
  stub.reset();
  stub.setScript([chat("one"), chat("two")]);
  const messages = start("first");
  await agent.runAgentTurn({ messages });
  assert.equal(messages.length, 3, "system + user + assistant");
  // Lesson 1.3 dropped trimMessages, so the CLI's array simply keeps growing.
  messages.push({ role: "user", content: "second" });
  await agent.runAgentTurn({ messages });
  assert.equal(messages.length, 5, "the second turn appended to the same transcript");
  const secondBody = stub.requests.at(-1).body.messages;
  assert.equal(secondBody.length, 4);
  assert.ok(secondBody.some((m) => m.content === "one"), "turn one's reply is still in context");
});
