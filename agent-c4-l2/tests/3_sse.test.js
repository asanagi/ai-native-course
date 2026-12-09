// tests/3_sse.test.js — Layer 3: lesson 4.2 streaming and the cancel endpoint.
// /api/chat/stream, writeSse(), the activeRuns registry and the aborted/error
// split are all new in this lesson, so this layer asserts the wire format itself:
// event order, framing headers, and what a cancellation looks like to the client.
import test, { before, after } from "node:test";
import assert from "node:assert/strict";
import { makeWorkspace, removeWorkspace, sleep } from "./helpers/workspace.js";
import { startStubLLM, toolCallMessage } from "./helpers/stub_llm.js";
import { startFixtureServer } from "./helpers/server.js";
import { getJson, postJson, postSse, collectSse } from "./helpers/http.js";

let stub;
let srv;
let prevCwd;

before(async () => {
  prevCwd = process.cwd();
  stub = await startStubLLM();
  srv = await startFixtureServer({ llmBaseUrl: stub.baseUrl });
});

after(async () => {
  process.chdir(prevCwd);
  await srv.stop();
  await stub.close();
});

const names = (events) => events.map((e) => e.event);

// Cancelling the instant the run registers is a race, so poll until the registry
// actually holds the run. A false answer means "nothing active yet", never "fail".
async function cancelWhenActive(sessionId) {
  for (let attempt = 0; attempt < 30; attempt++) {
    const res = await postJson(srv.base, "/api/chat/cancel", { sessionId });
    if (res.json.cancelled) return res;
    await sleep(50);
  }
  throw new Error(`run for ${sessionId} never became active`);
}

test("a plain answer streams step_start, done, complete with SSE headers", async () => {
  stub.setScript([{ role: "assistant", content: "Streaming works." }]);
  const { status, contentType, events } = await postSse(srv.base, "/api/chat/stream", {
    sessionId: "sse-basic",
    message: "say something",
  });
  assert.equal(status, 200);
  assert.match(contentType, /text\/event-stream/);
  assert.deepEqual(names(events), ["step_start", "done", "complete"]);
  assert.equal(events[0].data.step, 1);
  assert.equal(events[0].data.maxSteps, 8);
  assert.equal(events[1].data.content, "Streaming works.");
  assert.equal(events.at(-1).data.reply, "Streaming works.");
  assert.equal(events.at(-1).data.sessionId, "sse-basic");
  assert.ok(Array.isArray(events.at(-1).data.sources));
});

test("tool traffic is streamed live, not held until the end", async () => {
  stub.setScript([
    toolCallMessage("read_file", { path: "docs/pricing.md" }, "call_sse_1"),
    { role: "assistant", content: "Read it." },
  ]);
  const { events } = await postSse(srv.base, "/api/chat/stream", {
    sessionId: "sse-tools",
    message: "read the pricing doc",
  });
  assert.deepEqual(names(events), [
    "step_start",
    "tool_start",
    "tool_end",
    "step_start",
    "done",
    "complete",
  ]);
  const start = events[1].data;
  assert.equal(start.name, "read_file");
  assert.equal(start.args, '{"path":"docs/pricing.md"}');
  assert.equal(start.parallel, false);
  assert.match(events[2].data.output, /Pro plan costs 29 dollars/);
  // The client needs sources to draw citation pills once the run lands.
  assert.deepEqual(
    events.at(-1).data.sources.map((s) => s.source),
    ["docs/pricing.md"]
  );
});

test("an empty message is rejected before any stream is opened", async () => {
  const res = await fetch(`${srv.base}/api/chat/stream`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ sessionId: "sse-empty", message: "  " }),
  });
  const body = await res.text();
  assert.equal(res.status, 400);
  // Returning JSON rather than a 200 event stream is what keeps the client's
  // error branch reachable.
  assert.match(res.headers.get("content-type"), /application\/json/);
  assert.equal(JSON.parse(body).error, "Message is required");
});

test("cancelling a live run ends the stream with aborted, never complete", async () => {
  stub.setScript([
    async () => {
      await sleep(1500);
      return { role: "assistant", content: "this answer is cancelled" };
    },
  ]);
  const collecting = collectSse(srv.base, "/api/chat/stream", {
    sessionId: "sse-cancel",
    message: "take your time",
  });
  const cancel = await cancelWhenActive("sse-cancel");
  assert.equal(cancel.json.cancelled, true);
  const events = await collecting;
  assert.equal(names(events).at(-1), "aborted");
  assert.equal(events.at(-1).data.message, "Run cancelled by user.");
  assert.ok(!names(events).includes("complete"), "a cancelled run must not claim success");
});

test("a cancelled turn is never persisted", async () => {
  // Same session as above: if the half-finished turn had been saved, the reloaded
  // session would show a user message with no reply.
  const { json } = await getJson(srv.base, "/api/sessions/sse-cancel");
  assert.deepEqual(json.session.entries, [], "an aborted run must leave no transcript behind");
});

test("cancel for a session with no live run reports false instead of failing", async () => {
  const { status, json } = await postJson(srv.base, "/api/chat/cancel", { sessionId: "never-ran" });
  assert.equal(status, 200);
  assert.equal(json.cancelled, false);
});

test("the run registry is emptied once a stream completes", async () => {
  stub.setScript([{ role: "assistant", content: "quick one" }]);
  const { events } = await postSse(srv.base, "/api/chat/stream", {
    sessionId: "sse-cleanup",
    message: "answer fast",
  });
  assert.equal(names(events).at(-1), "complete");
  const after = await postJson(srv.base, "/api/chat/cancel", { sessionId: "sse-cleanup" });
  assert.equal(after.json.cancelled, false, "activeRuns leaked an entry after completion");
});

test("an exhausted step budget surfaces as error, distinct from a user abort", async () => {
  stub.setScript((body) => toolCallMessage("get_local_time", {}, `call_loop_${body.messages.length}`));
  const { events } = await postSse(srv.base, "/api/chat/stream", {
    sessionId: "sse-maxsteps",
    message: "loop forever",
  });
  assert.deepEqual(names(events).slice(-1), ["error"]);
  assert.match(events.at(-1).data.error, /Agent reached maxSteps \(8\) without a final answer\./);
  assert.ok(!names(events).includes("aborted"), "a budget overrun is not a cancellation");
});

test("the legacy JSON endpoint still works alongside the stream", async () => {
  stub.setScript([{ role: "assistant", content: "legacy path" }]);
  const { status, json } = await postJson(srv.base, "/api/chat", {
    sessionId: "sse-legacy",
    message: "old way",
  });
  assert.equal(status, 200);
  assert.equal(json.reply, "legacy path");
});
