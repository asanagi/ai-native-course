// tests/2_abort.test.js — Layer 2: lesson 4.2 cancellation inside the loop.
// src/agent.js grew throwIfAborted() and a signal parameter in this lesson. These
// tests pin where the checkpoints actually sit and, just as importantly, what
// cancellation does NOT do: it does not roll a tool back.
import test, { before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";
import { makeWorkspace, removeWorkspace, sleep } from "./helpers/workspace.js";
import { startStubLLM, toolCallMessage, toolCallsMessage } from "./helpers/stub_llm.js";

let ws;
let stub;
let runAgentTurn;
let callLLM;
let prevCwd;

before(async () => {
  prevCwd = process.cwd();
  ws = await makeWorkspace();
  stub = await startStubLLM();
  process.env.LLM_BASE_URL = stub.baseUrl;
  process.env.LLM_API_KEY = "test-key";
  process.env.LLM_MODEL = "stub-model";
  process.chdir(ws.root);
  ({ runAgentTurn } = await import("../src/agent.js"));
  ({ callLLM } = await import("../src/llm.js"));
});

after(async () => {
  process.chdir(prevCwd);
  await stub.close();
  await removeWorkspace(ws.root);
});

const isAbortError = (err) => err?.name === "AbortError";

test("an already-aborted signal never contacts the provider", async () => {
  stub.setScript([{ role: "assistant", content: "should never run" }]);
  const seen = stub.requests.length;
  const ac = new AbortController();
  ac.abort();
  await assert.rejects(
    () => runAgentTurn({ messages: [{ role: "user", content: "hi" }], signal: ac.signal }),
    isAbortError
  );
  assert.equal(stub.requests.length, seen, "a cancelled run must not spend an API call");
});

test("aborting during a parallel batch stops the remaining calls from starting", async () => {
  const batch = toolCallsMessage([
    ["get_local_time", {}],
    ["get_local_time", {}],
    ["get_local_time", {}],
  ]);
  stub.setScript([batch]);
  const ac = new AbortController();
  const events = [];
  const messages = [{ role: "user", content: "three reads" }];
  await assert.rejects(
    () =>
      runAgentTurn({
        messages,
        signal: ac.signal,
        onEvent: (ev) => {
          events.push(ev);
          if (ev.type === "tool_start") ac.abort();
        },
      }),
    isAbortError
  );
  // The first start fires, the abort lands, and the second start is blocked by
  // the per-call checkpoint rather than being emitted.
  assert.equal(events.filter((e) => e.type === "tool_start").length, 1);
  assert.equal(events.filter((e) => e.type === "tool_end").length, 0);
  assert.equal(messages.some((m) => m.role === "tool"), false, "no orphan tool results are recorded");
});

test("cancelling a write does not roll the file back — it only stops the loop", async () => {
  stub.setScript([toolCallMessage("write_file", { path: "half-done.txt", content: "written" })]);
  const ac = new AbortController();
  const messages = [{ role: "user", content: "write it then stop" }];
  await assert.rejects(
    () =>
      runAgentTurn({
        messages,
        signal: ac.signal,
        onEvent: (ev) => {
          if (ev.type === "tool_start") ac.abort();
        },
      }),
    isAbortError
  );
  // Honest pin: executeTool already ran, so the effect survives. Cancellation is
  // cooperative between steps, not transactional.
  assert.equal(await fs.readFile(path.join(ws.root, "half-done.txt"), "utf8"), "written");
  assert.equal(messages.some((m) => m.role === "tool"), false, "but the turn is never completed");
});

test("an aborted in-flight request reaches fetch, so the socket closes", async () => {
  stub.setScript([
    async () => {
      await sleep(400);
      return { role: "assistant", content: "far too late" };
    },
  ]);
  const ac = new AbortController();
  const pending = callLLM([{ role: "user", content: "slow answer" }], [], { signal: ac.signal });
  await sleep(60);
  ac.abort();
  await assert.rejects(pending, isAbortError);
});

test("no signal behaves exactly like lesson 4.1", async () => {
  stub.setScript([
    toolCallMessage("get_local_time", {}),
    { role: "assistant", content: "still works" },
  ]);
  const events = [];
  const reply = await runAgentTurn({
    messages: [{ role: "user", content: "time?" }],
    onEvent: (ev) => events.push(ev),
  });
  assert.equal(reply, "still works");
  assert.deepEqual(events.map((e) => e.type), [
    "step_start",
    "tool_start",
    "tool_end",
    "step_start",
    "done",
  ]);
});
