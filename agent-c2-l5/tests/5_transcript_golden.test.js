// tests/5_transcript_golden.test.js  (Layer 4 — lesson 2.5 "Run & Verify" replay)
// Steps 1-4 of lesson_page.md, against the shipped src/server.js in a child process with the
// stub provider answering exactly the way the lesson narration says the model did. The point
// is the on-screen contract: which card is drawn, what the drawer shows, and what survives a
// switch, an F5 and a Node restart.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import { readJson, sleep } from "./helpers/workspace.js";
import { startStudio, restartStudio } from "./helpers/studio.js";
import { startStubLLM, llmRouter, toolCallMessage } from "./helpers/stub_llm.js";

const stub = await startStubLLM();
const studio = await startStudio({ llmBaseUrl: stub.baseUrl });
let next;
let firstId = "";
let secondId = "";

test.after(async () => {
  await next?.stop();
  await studio.stop();
  await stub.close();
});

// public/index.html draws the result of every tool call through this exact preview.
const preview = (out) => out.slice(0, 220) + (out.length > 220 ? "..." : "");
const SUMMARY = { role: "assistant", content: "- folded the earlier turns" };
const SAVE_LINE = "Remember that production API port is 9443.";
const AUDIT_LINE = "Run a security audit on src/sessions.js.";

async function say(sessionId, message, chat, summary = [SUMMARY]) {
  const router = llmRouter({ chatReplies: chat, summaryReplies: summary });
  stub.setScript(router);
  const res = await studio.post("/api/chat", { sessionId, message });
  stub.setScript(null);
  return { res, router, body: res.json };
}

test("step 1: opening http://127.0.0.1:3000/ lands on one empty session", async () => {
  const { sessions } = (await studio.get("/api/sessions")).json;
  assert.equal(sessions.length, 1, "the studio bootstraps a first session instead of an empty list");
  [firstId] = sessions.map((s) => s.id);
  assert.match(firstId, /^s_[a-z0-9]+$/, "src/sessions.js names it s_<timestamp base36>");
  assert.equal(sessions[0].title, "New Session");
  assert.equal(sessions[0].turns, 0);
  const opened = (await studio.get(`/api/sessions/${firstId}`)).json.session;
  assert.deepEqual(opened.entries, [], "the center pane starts blank");
  assert.deepEqual(opened.loadedSkills, []);
});

test("step 2: the save_memory card appears and Saved Memories updates in the same reply", async () => {
  const save = toolCallMessage("save_memory", { key: "production_api_port", value: "9443", category: "project" });
  const reply1 = "Saved. The production API port is 9443 for every deployment answer.";
  const { body } = await say(firstId, SAVE_LINE, [save, { role: "assistant", content: reply1 }]);
  assert.equal(body.steps.length, 1);
  assert.equal(body.steps[0].name, "save_memory");
  assert.equal(body.steps[0].args, '{"key":"production_api_port","value":"9443","category":"project"}');
  // The drawer state the page renders without a second round trip: one card, key/category/value.
  assert.deepEqual(body.memories, [
    { key: "production_api_port", value: "9443", category: "project", updatedAt: JSON.parse(body.steps[0].output).entry.updatedAt },
  ]);
  assert.equal(body.memories.length, 1, "memoryCount reads 1");
  assert.equal(body.skills.map((s) => s.name).join(), "migration-check,security-audit", "Skills count stays 2");
  assert.ok(preview(body.steps[0].output).startsWith('{"status":"saved"'), "the card shows the whole receipt");
  assert.equal(preview(body.steps[0].output), body.steps[0].output, "220 chars is enough here");
  assert.equal(body.reply, reply1);
});

test("step 3: load_skill fires and security-audit lights up with a LOADED badge", async () => {
  const load = toolCallMessage("load_skill", { name: "security-audit" });
  const reply2 = "src/sessions.js: ids are sanitized before the path join, so no traversal; no secrets in the store.";
  const { body } = await say(firstId, AUDIT_LINE, [load, { role: "assistant", content: reply2 }]);
  assert.equal(body.steps[0].name, "load_skill");
  const skill = JSON.parse(body.steps[0].output);
  assert.equal(skill.found, true);
  assert.ok(skill.instructions.startsWith("# Security Audit Workflow"), skill.instructions.slice(0, 60));
  assert.ok(preview(body.steps[0].output).includes("Security Audit Workflow"), "the playbook is visible on the card");
  // The page's badge rule, applied to the payload this response carries.
  const isLoaded = (name) => body.loadedSkills.includes(name);
  assert.deepEqual(body.loadedSkills, ["security-audit"]);
  assert.ok(body.skills.every((s) => isLoaded(s.name) === (s.name === "security-audit")), "exactly one green card");
  assert.equal(body.reply, reply2);
});

test("step 4: + New files a second session and the two stay apart", async () => {
  await sleep(20);
  const created = (await studio.post("/api/sessions")).json.session;
  secondId = created.id;
  assert.match(secondId, /^s_[a-z0-9]+$/);
  assert.notEqual(secondId, firstId);
  assert.deepEqual(created.entries, [], "a blank log, not the previous chat");
  assert.equal(created.title, "New Session");
  const { sessions } = (await studio.get("/api/sessions")).json;
  assert.equal(sessions.length, 2);
  assert.ok(list_order_is_newest_first(sessions), `sidebar order: ${sessions.map((s) => s.updatedAt)}`);
  const row = sessions.find((s) => s.id === firstId);
  // PIN: the sidebar count comes from the stored transcript, and compaction turned turn 1's
  // user message into a system summary, so two asked questions list as 1 turn(s).
  assert.equal(row.turns, 1, `the folded turn is no longer counted: ${JSON.stringify(row)}`);
  const stored = await readJson(studio.ws.sessionFile(firstId));
  assert.equal(stored.messages.filter((m) => m.role === "user").length, 1);
  assert.equal(row.title, SAVE_LINE, "the title keeps the folded first question");
  assert.deepEqual(row.loadedSkills, ["security-audit"], "the badge source survives the list round trip");
  const fresh = await readJson(studio.ws.sessionFile(secondId));
  assert.deepEqual(fresh.messages.map((m) => m.role), ["system"], "the new session is one fresh prompt on disk");
});

test("step 4: F5 restores the summary card, turn 2's tool card, the memory and the badge", async () => {
  const { session } = (await studio.get(`/api/sessions/${firstId}`)).json;
  assert.deepEqual(session.entries.map((e) => e.kind), ["summary", "user", "tool", "assistant"]);
  assert.equal(session.entries[0].content, "[Conversation Summary]:\n- folded the earlier turns");
  assert.equal(session.entries[1].content, AUDIT_LINE, "turn 1 is folded away, turn 2 is verbatim");
  assert.equal(session.entries[2].name, "load_skill");
  assert.ok(session.entries[2].output.includes("# Security Audit Workflow"));
  assert.ok(!session.entries.some((e) => e.content?.includes("9443") && e.kind === "user"), "the saved fact now lives in the drawer");
  assert.deepEqual(session.loadedSkills, ["security-audit"]);
  const state = (await studio.get("/api/state")).json;
  assert.equal(state.memories.length, 1, "the drawer re-reads .agent/memory.json from disk");
  assert.equal(state.memories[0].value, "9443");
});

test("the saved session file is the readable JSON the lesson prints out", async () => {
  const raw = await fs.readFile(studio.ws.sessionFile(firstId), "utf8");
  assert.ok(raw.endsWith("\n"), "a trailing newline, so git diffs stay clean");
  assert.match(raw, /^  "id": "s_[a-z0-9]+",$/m);
  assert.ok(raw.includes('\n    {\n      "role": "system"'), "two-space JSON indent, readable in an editor");
  const parsed = JSON.parse(raw);
  assert.deepEqual(parsed.messages.map((m) => m.role), ["system", "system", "user", "assistant", "tool", "assistant"]);
  assert.equal(parsed.title, SAVE_LINE);
  assert.equal(parsed.title.length, 42, "the lesson's own sentence sits exactly on the 42-char cap");
  // PIN: this is the exact key order saveSession() writes, and the 2.5 lesson page now shows
  // it the same way (the doc used to list loadedSkills before messages). A field rename breaks here.
  assert.deepEqual(Object.keys(parsed), ["id", "title", "updatedAt", "messages", "loadedSkills"]);
});

test("restarting Node keeps every session, card and memory on disk", async () => {
  const before = await readJson(studio.ws.sessionFile(firstId));
  next = await restartStudio(studio, { llmBaseUrl: stub.baseUrl });
  assert.equal(next.root, studio.root, "the same folder, a brand new process");
  assert.match(next.log(), /^Stateful Agent Studio running at http:\/\/127\.0\.0\.1:\d+$/m);
  const { sessions } = (await next.get("/api/sessions")).json;
  assert.deepEqual(sessions.map((s) => s.id).sort(), [firstId, secondId].sort());
  const reopened = (await next.get(`/api/sessions/${firstId}`)).json.session;
  assert.deepEqual(reopened.entries.map((e) => e.kind), ["summary", "user", "tool", "assistant"]);
  assert.deepEqual(reopened.loadedSkills, ["security-audit"]);
  assert.equal((await next.get("/api/state")).json.memories.length, 1);
  assert.deepEqual(await readJson(next.ws.sessionFile(firstId)), before, "opening a session never rewrites it");
});

// Last, because the turn below rewrites the first session's transcript again.
test("an old session picks up today's AGENTS.md, memory and folded history on its next turn", async () => {
  await studio.ws.write("AGENTS.md", "# PulseMetrics Engineering Rules\n\n- **Language**: Answer in Japanese from now on.\n");
  const router = llmRouter({ chatReplies: [{ role: "assistant", content: "こんにちは。" }], summaryReplies: [SUMMARY] });
  stub.setScript(router);
  const res = await next.post("/api/chat", { sessionId: firstId, message: "hello again" });
  stub.setScript(null);
  assert.equal(res.status, 200, res.text.slice(0, 200));
  const sent = router.seen.chat[0].messages;
  assert.ok(sent[0].content.includes("- **Language**: Answer in Japanese from now on."), "the edited rule is live");
  assert.ok(!sent[0].content.includes("Never suggest Express"), "the replaced head took the old rule with it");
  assert.ok(sent[0].content.includes("- [project] production_api_port: 9443"), "the memory is in the prompt too");
  assert.ok(sent[1].content.startsWith("[Conversation Summary]:"), "the folded history rides along");
  assert.equal(sent.filter((m) => m.role === "tool").length, 1, "only the kept load_skill receipt");
});

function list_order_is_newest_first(sessions) {
  return sessions.every((s, i) => i === 0 || sessions[i - 1].updatedAt >= s.updatedAt);
}
