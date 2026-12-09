// tests/3_server.test.js — Layer 3: the real HTTP/SSE surface of server.js.
// The server runs as a child process with cwd = fixture workspace and
// LLM_BASE_URL pointed at the local stub, so routes, session persistence and
// the streamed event sequence are exercised end-to-end without any model.
import test, { before, after } from "node:test";
import assert from "node:assert/strict";
import { PNG_1X1_DATA_URL } from "./helpers/workspace.js";
import { startStubLLM, toolCallMessage } from "./helpers/stub_llm.js";
import { startFixtureServer } from "./helpers/server.js";
import { postJson, postSse } from "./helpers/http.js";

const IMG = "assets/architecture-diagram.png";
let stub;
let srv;

before(async () => {
  stub = await startStubLLM();
  srv = await startFixtureServer({ llmBaseUrl: stub.baseUrl });
});

after(async () => {
  await srv?.stop();
  await stub?.close();
});

test("GET / serves the studio with the image-attach affordance from the video", async () => {
  const res = await fetch(`${srv.base}/`);
  assert.equal(res.status, 200);
  const html = await res.text();
  assert.match(html, /id="attachBtn"/);
  assert.match(html, /Attach image \(PNG\/JPEG\/WebP/i);
  assert.match(html, /accept="image\/png,image\/jpeg,image\/webp"/);
});

test("GET /api/state exposes memories, skills and RAG stats", async () => {
  const res = await fetch(`${srv.base}/api/state`);
  assert.equal(res.status, 200);
  const json = await res.json();
  assert.ok(Array.isArray(json.memories));
  assert.ok(Array.isArray(json.skills));
  assert.equal(typeof json.ragStats.ready, "boolean");
});

test("an empty chat message is rejected with 400 JSON before the stream opens", async () => {
  const { status, json } = await postJson(srv.base, "/api/chat/stream", { message: "   " });
  assert.equal(status, 400);
  assert.equal(json.error, "Message is required");
});

test("unknown routes and idle cancels answer cleanly", async () => {
  const res = await fetch(`${srv.base}/api/nope`);
  assert.equal(res.status, 404);
  const { status, json } = await postJson(srv.base, "/api/chat/cancel", { sessionId: "nobody-running" });
  assert.equal(status, 200);
  assert.equal(json.cancelled, false);
});

test("vision chat streams the scripted SSE sequence and persists the bridged turns", async () => {
  const reqsBefore = stub.requests.length;
  stub.setScript([
    toolCallMessage("inspect_image", { path: IMG }, "srv_inspect"),
    { role: "assistant", content: "The diagram flows Browser to Server over SSE." },
  ]);
  const events = await postSse(srv.base, "/api/chat/stream", {
    sessionId: "vision-test",
    message: `Inspect ${IMG} from disk and summarize it.`,
    // One genuine attachment plus junk the server must drop.
    images: [PNG_1X1_DATA_URL, "https://evil.example/x.png", "   "],
  });

  assert.deepEqual(
    events.map((e) => e.event),
    ["step_start", "tool_start", "tool_end", "step_start", "done", "complete"]
  );
  const toolStart = events[1].data;
  assert.equal(toolStart.name, "inspect_image");
  assert.equal(toolStart.args, JSON.stringify({ path: IMG }));
  const complete = events.at(-1).data;
  assert.equal(complete.reply, "The diagram flows Browser to Server over SSE.");
  assert.equal(complete.sessionId, "vision-test");

  // buildUserContent contract: the provider saw text + exactly one image part.
  const chatReqs = stub.requests.slice(reqsBefore).filter((r) => r.url === "/chat/completions");
  const firstUser = chatReqs[0].body.messages.findLast(
    (m) => m.role === "user" && Array.isArray(m.content)
  );
  assert.equal(firstUser.content[0].type, "text");
  assert.equal(firstUser.content.filter((p) => p.type === "image_url").length, 1);
  assert.equal(firstUser.content[1].image_url.url, PNG_1X1_DATA_URL);

  // The persisted session replays the lesson UI: tool chip summary text,
  // companion user turn, and no citation sources for inspect_image.
  const res = await fetch(`${srv.base}/api/sessions/vision-test`);
  const { session } = await res.json();
  const tool = session.entries.find((e) => e.kind === "tool");
  assert.equal(tool.name, "inspect_image");
  assert.equal(tool.output, `Loaded image ${IMG} into the conversation for visual inspection.`);
  const companion = session.entries.findLast(
    (e) => e.kind === "user" && Array.isArray(e.content) &&
      e.content[0]?.text?.startsWith("Here is the ")
  );
  assert.equal(companion.content[0].text, `Here is the ${IMG} requested via inspect_image:`);
  assert.deepEqual(session.sources, []);

  // Regression: the first turn is multimodal, so the title must still be
  // derived from its text part (deriveTitle once threw on array content and
  // killed saveSession, turning every vision chat into an SSE error event).
  assert.ok(
    session.title.startsWith("Inspect assets/architecture-diagram"),
    `unexpected title derived from a vision turn: ${JSON.stringify(session.title)}`
  );
});
