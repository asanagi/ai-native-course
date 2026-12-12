// tests/3_api_chat.test.js  (Layer 3 — lesson 2.5 delta: POST /api/chat lifecycle)
// One chat turn is where every Class 2 layer meets: the run, the load_skill tracking, the
// sliding-window compaction, the disk write and the refreshed drawer state in the reply.
// All of it is asserted over HTTP against the real server and the real files.
import test from "node:test";
import assert from "node:assert/strict";
import { readJson } from "./helpers/workspace.js";
import { startStudio } from "./helpers/studio.js";
import { startStubLLM, llmRouter, isSummaryRequest, toolCallMessage, toolCallsMessage } from "./helpers/stub_llm.js";

const stub = await startStubLLM();
const studio = await startStudio({ llmBaseUrl: stub.baseUrl });

test.after(async () => {
  await studio.stop();
  await stub.close();
});

const SUMMARY = { role: "assistant", content: "- folded the earlier turns" };

async function turn(sessionId, message, chat, summary = [SUMMARY]) {
  const router = llmRouter({ chatReplies: chat, summaryReplies: summary });
  stub.setScript(router);
  const res = await studio.post("/api/chat", { sessionId, message });
  stub.setScript(null);
  return { res, router, body: res.json };
}

test("a plain turn persists both sides of the exchange", async () => {
  const { res, body } = await turn("turn1", "hi", [{ role: "assistant", content: "hello back" }]);
  assert.equal(res.status, 200);
  assert.deepEqual(
    Object.keys(body).sort(),
    ["loadedSkills", "memories", "reply", "sessionId", "sessions", "skills", "steps", "title"]
  );
  assert.equal(body.sessionId, "turn1");
  assert.equal(body.title, "hi");
  assert.deepEqual(body.steps, []);
  assert.equal(body.reply, "hello back");
  const onDisk = await readJson(studio.ws.sessionFile("turn1"));
  assert.deepEqual(onDisk.messages.map((m) => m.role), ["system", "user", "assistant"]);
  assert.equal(onDisk.messages[2].content, "hello back");
});

test("the stored head is today's assembled prompt, not a leftover constant", async () => {
  const onDisk = await readJson(studio.ws.sessionFile("turn1"));
  assert.match(onDisk.messages[0].content, /^You are a local Node\.js engineering assistant\./);
  assert.ok(onDisk.messages[0].content.includes("## Available Skills (Catalog Only)"));
  assert.ok(onDisk.messages[0].content.includes("Never suggest Express"));
});

test("a save_memory turn returns the drawer's new state in the same response", async () => {
  const save = toolCallMessage("save_memory", { key: "production_api_port", value: "9443", category: "project" });
  const { body } = await turn("memories", "Remember that production API port is 9443.", [
    save,
    { role: "assistant", content: "Saved: the production API port is 9443." },
  ]);
  assert.equal(body.steps.length, 1);
  assert.equal(body.steps[0].name, "save_memory");
  assert.equal(body.steps[0].args, '{"key":"production_api_port","value":"9443","category":"project"}');
  const receipt = JSON.parse(body.steps[0].output);
  assert.equal(receipt.status, "saved");
  assert.equal(receipt.total, 1);
  assert.deepEqual(body.memories, [
    { key: "production_api_port", value: "9443", category: "project", updatedAt: receipt.entry.updatedAt },
  ]);
  assert.equal(body.title, "Remember that production API port is 9443.");
});

test("the saved fact is in the next turn's prompt without another tool call", async () => {
  const { router } = await turn("memories", "what port does production use?", [
    { role: "assistant", content: "9443." },
  ]);
  const prompt = router.seen.chat[0].messages[0].content;
  assert.ok(prompt.includes("- [project] production_api_port: 9443"), prompt.slice(-240));
  assert.equal(router.seen.chat.length, 1, "the answer needs no tool round this turn");
  const cards = router.seen.chat[0].messages.filter((m) => m.role === "tool");
  assert.equal(cards.length, 1, "the only tool message is last turn's save receipt");
  assert.equal(JSON.parse(cards[0].content).status, "saved");
});

test("a load_skill call is remembered on the session", async () => {
  const load = toolCallMessage("load_skill", { name: "security-audit" });
  const { body } = await turn("audited", "Run a security audit on src/sessions.js.", [
    load,
    { role: "assistant", content: "Audit done: no traversal, no secrets." },
  ]);
  assert.deepEqual(body.loadedSkills, ["security-audit"]);
  assert.equal((await readJson(studio.ws.sessionFile("audited"))).loadedSkills.join(), "security-audit");
  const row = body.sessions.find((s) => s.id === "audited");
  assert.deepEqual(row.loadedSkills, ["security-audit"], "the sidebar row carries the badge source");
});

test("PIN: the badge trusts the model's argument, even for a skill that does not exist", async () => {
  const load = toolCallMessage("load_skill", { name: "release-checklist" });
  const { body } = await turn("ghost", "Follow the release checklist.", [
    load,
    { role: "assistant", content: "Sorry, that playbook is not installed." },
  ]);
  assert.deepEqual(body.loadedSkills, ["release-checklist"]);
  assert.deepEqual(JSON.parse(body.steps[0].output), {
    found: false,
    error: 'Skill "release-checklist" not found.',
    available: ["migration-check", "security-audit"],
  });
});

test("several tool calls in one reply become one card each, in order", async () => {
  const both = toolCallsMessage([
    ["list_dir", { path: "src" }],
    ["get_local_time", {}],
  ]);
  const { body } = await turn("multi", "list src and tell me the time", [
    both,
    { role: "assistant", content: "files listed, time fetched" },
  ]);
  assert.deepEqual(body.steps.map((s) => s.name), ["list_dir", "get_local_time"]);
  assert.ok(body.steps[0].output.includes("server.js"));
  assert.match(body.steps[1].output, /^\d{4}-\d{2}-\d{2}T/);
});

test("sessions stay independent, and the list reports both", async () => {
  const { body } = await turn("second", "a different chat", [{ role: "assistant", content: "noted" }]);
  const ids = body.sessions.map((s) => s.id);
  assert.ok(ids.includes("second") && ids.includes("memories"), ids.join(","));
  const memoriesTurns = body.sessions.find((s) => s.id === "memories").turns;
  assert.equal(memoriesTurns, 2, "its own two user turns, not the whole store");
  const second = await readJson(studio.ws.sessionFile("second"));
  assert.deepEqual(second.messages.map((m) => m.role).slice(1), ["user", "assistant"]);
});

test("turn two folds the older exchange into a summary card", async () => {
  stub.setScript(
    llmRouter({
      chatReplies: [
        toolCallMessage("load_skill", { name: "security-audit" }),
        { role: "assistant", content: "audit one done" },
        { role: "assistant", content: "audit two done" },
      ],
      summaryReplies: [SUMMARY],
    })
  );
  await studio.post("/api/chat", { sessionId: "folding", message: "audit the server" });
  stub.setScript(null);
  const second = await turn("folding", "now audit src/sessions.js", [
    toolCallMessage("load_skill", { name: "migration-check" }),
    { role: "assistant", content: "audited" },
  ]);
  assert.equal(second.res.status, 200);
  const onDisk = await readJson(studio.ws.sessionFile("folding"));
  assert.equal(onDisk.messages.length, 6, JSON.stringify(onDisk.messages.map((m) => m.role)));
  assert.ok(onDisk.messages[1].content.startsWith("[Conversation Summary]:\n"), onDisk.messages[1].content);
  assert.equal(onDisk.messages[1].role, "system");
  assert.match(onDisk.messages[1].content, /folded the earlier turns/);
  assert.ok(onDisk.messages[0].content.includes("## Workspace Rules (AGENTS.md)"), "the head is still the dynamic prompt");
  assert.ok(second.router.seen.summary.length >= 1, "the summarizer was really called");
  assert.ok(isSummaryRequest(second.router.seen.summary[0]));
  const { session } = (await studio.get("/api/sessions/folding")).json;
  assert.equal(session.entries[0].kind, "summary", "the reload draws the folded card");
});

test("the summarizer sees the transcript it is compressing", async () => {
  const router = llmRouter({
    chatReplies: [
      toolCallMessage("save_memory", { key: "db", value: "postgres", category: "project" }),
      { role: "assistant", content: "saved" },
      { role: "assistant", content: "and again" },
      { role: "assistant", content: "done" },
    ],
    summaryReplies: [SUMMARY],
  });
  stub.setScript(router);
  await studio.post("/api/chat", { sessionId: "longchat", message: "one" });
  await studio.post("/api/chat", { sessionId: "longchat", message: "two" });
  await studio.post("/api/chat", { sessionId: "longchat", message: "three" });
  stub.setScript(null);
  const transcript = router.seen.summary.at(-1).messages[1].content;
  assert.ok(transcript.includes("one"), transcript.slice(0, 200));
  assert.ok(!transcript.includes("three"), "the recent turns stay verbatim instead of being folded");
  const onDisk = await readJson(studio.ws.sessionFile("longchat"));
  assert.equal(onDisk.messages.filter((m) => m.content?.startsWith("[Conversation Summary]:")).length, 1);
});

test("a provider failure answers 500, and PIN: the session it had to open stays behind", async () => {
  stub.setScript([{ __status: 502, __body: "provider down" }]);
  const res = await studio.post("/api/chat", { sessionId: "broken", message: "will this survive?" });
  stub.setScript(null);
  assert.equal(res.status, 500);
  assert.deepEqual(res.json, { error: "HTTP 502: provider down" });
  // loadSession() falls back to createSession(), which writes immediately, so the
  // failed turn leaves an empty transcript on disk instead of nothing at all.
  const onDisk = await readJson(studio.ws.sessionFile("broken"));
  assert.deepEqual(onDisk.messages.map((m) => m.role), ["system"]);
  assert.equal(onDisk.title, "New Session");
  const row = (await studio.get("/api/sessions")).json.sessions.find((s) => s.id === "broken");
  assert.equal(row.turns, 0, "the lost user turn was never persisted");
});

test("the studio outlives a runaway turn and keeps serving", async () => {
  const loop = toolCallMessage("list_dir", { path: "src" });
  const router = llmRouter({ chatReplies: [loop], summaryReplies: [SUMMARY] });
  stub.setScript(router);
  const res = await studio.post("/api/chat", { sessionId: "loopy", message: "loop forever" });
  stub.setScript(null);
  assert.equal(res.status, 500);
  assert.match(res.json.error, /Agent reached maxSteps \(8\) without a final answer\./);
  assert.equal(router.seen.chat.length, 8, `${router.seen.chat.length} requests before the guard`);
  const recovered = await turn("loopy", "still there?", [{ role: "assistant", content: "yes" }]);
  assert.equal(recovered.res.status, 200);
  assert.equal(recovered.body.reply, "yes");
});

test("PIN: the chat route ignores the session title the browser sends", async () => {
  const res = await studio.post("/api/chat", {
    sessionId: "titled",
    message: "hello there",
    title: "My Important Chat",
  });
  assert.equal(res.status, 200);
  assert.equal(res.json.title, "hello there", "titles are always derived from the transcript");
});
