// tests/2_api_surface.test.js  (Layer 3 — lesson 2.5 delta: src/server.js REST surface)
// The shipped src/server.js runs as a child process against the stub provider, and every
// assertion goes through real fetch calls, because the lesson's promise is about what the
// browser receives. LLM replies barely matter here, so the stub is scripted per test.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";
import { removeWorkspace, readJson } from "./helpers/workspace.js";
import { startStudio } from "./helpers/studio.js";
import { startStubLLM } from "./helpers/stub_llm.js";

const stub = await startStubLLM();
const studio = await startStudio({ llmBaseUrl: stub.baseUrl });
const stray = [];

test.after(async () => {
  await studio.stop().catch(() => {});
  for (const root of stray) await removeWorkspace(root);
  await stub.close();
});

const HEAD = { role: "system", content: "old prompt that a reload replaces" };

test("the console line names the studio stateful, on the port the browser opens", () => {
  assert.equal(studio.log().trim(), `Stateful Agent Studio running at ${studio.base}`);
});

test("GET / serves the three-pane page", async () => {
  const res = await studio.get("/");
  assert.equal(res.status, 200);
  assert.equal(res.headers.get("content-type"), "text/html; charset=utf-8");
  assert.match(res.text, /^<!doctype html>/i);
  assert.equal(res.text, await fs.readFile(path.join(studio.root, "public", "index.html"), "utf8"));
  assert.ok(res.text.includes("Saved Memories"));
});

test("GET /api/state feeds the drawer from live files", async () => {
  const res = await studio.get("/api/state");
  assert.equal(res.status, 200);
  assert.equal(res.headers.get("content-type"), "application/json");
  assert.deepEqual(res.json.memories, []);
  assert.deepEqual(
    res.json.skills.map((s) => s.name),
    ["migration-check", "security-audit"]
  );
});

test("PIN: /api/state hands the browser absolute paths from the server disk", async () => {
  const { skills } = (await studio.get("/api/state")).json;
  assert.ok(path.isAbsolute(skills[0].path), skills[0].path);
  assert.ok(skills[0].path.startsWith(studio.root), "the workspace root leaks to the page");
});

test("a state of memories is what the drawer will render", async () => {
  await studio.ws.write(
    path.join(".agent", "memory.json"),
    JSON.stringify([{ key: "production_api_port", value: "9443", category: "project" }], null, 2) + "\n"
  );
  const { memories } = (await studio.get("/api/state")).json;
  assert.deepEqual(memories, [{ key: "production_api_port", value: "9443", category: "project" }]);
  await fs.rm(studio.ws.file(".agent", "memory.json"), { force: true });
});

test("GET /api/sessions bootstraps a first session instead of returning nothing", async () => {
  const res = await studio.get("/api/sessions");
  assert.equal(res.status, 200);
  assert.equal(res.json.sessions.length, 1, JSON.stringify(res.json.sessions));
  const [row] = res.json.sessions;
  assert.deepEqual(Object.keys(row).sort(), ["id", "loadedSkills", "title", "turns", "updatedAt"]);
  assert.equal(row.title, "New Session");
  assert.equal(row.turns, 0);
  const onDisk = await readJson(studio.ws.sessionFile(row.id));
  assert.equal(onDisk.messages[0].role, "system", "the auto session is a real file");
});

test("POST /api/sessions files a fresh session and answers with an empty log", async () => {
  const res = await studio.post("/api/sessions");
  assert.equal(res.status, 201);
  assert.deepEqual(res.json.session.entries, []);
  assert.equal(res.json.session.title, "New Session");
  assert.match(res.json.session.id, /^s_[a-z0-9]+$/);
  const listed = (await studio.get("/api/sessions")).json.sessions;
  assert.equal(listed.length, 2, "and it shows up in the left sidebar list");
});

test("GET /api/sessions/:id maps the transcript to display entries", async () => {
  await studio.seedSession({
    id: "mapped",
    title: "Audit chat",
    loadedSkills: ["security-audit"],
    messages: [
      HEAD,
      { role: "system", content: "[Conversation Summary]:\n- folded intro" },
      { role: "user", content: "hello" },
      { role: "assistant", tool_calls: [{ id: "c1", function: { name: "load_skill", arguments: '{"name":"security-audit"}' } }] },
      { role: "tool", tool_call_id: "c1", content: "{ instructions }" },
      { role: "assistant", content: "audited" },
    ],
  });
  const res = await studio.get("/api/sessions/mapped");
  assert.equal(res.status, 200);
  const { session } = res.json;
  assert.equal(session.id, "mapped");
  assert.equal(session.title, "Audit chat");
  assert.deepEqual(session.loadedSkills, ["security-audit"]);
  assert.deepEqual(session.entries.map((e) => e.kind), ["summary", "user", "tool", "assistant"]);
  assert.deepEqual(session.entries[2], {
    kind: "tool",
    name: "load_skill",
    args: '{"name":"security-audit"}',
    output: "{ instructions }",
  });
  assert.equal(session.entries[0].content, "[Conversation Summary]:\n- folded intro");
});

test("PIN: a tool message whose call id is unknown keeps the card, but never its output", async () => {
  await studio.seedSession({
    id: "orphan",
    messages: [HEAD, { role: "tool", tool_call_id: "never_asked", content: "dropped output" }],
  });
  const { session } = (await studio.get("/api/sessions/orphan")).json;
  assert.deepEqual(session.entries, [], "an orphan tool message renders nothing at all");
});

test("a bare assistant greeting without content is not turned into an empty bubble", async () => {
  await studio.seedSession({
    id: "silent",
    messages: [HEAD, { role: "assistant", content: null }, { role: "assistant", content: "there" }],
  });
  const { session } = (await studio.get("/api/sessions/silent")).json;
  assert.deepEqual(session.entries.map((e) => [e.kind, e.content]), [["assistant", "there"]]);
});

test("PIN: the entry mapping drops index 0 whatever it holds, like loadSession does", async () => {
  await studio.seedSession({
    id: "nohead",
    messages: [{ role: "user", content: "my first line is the head" }, { role: "assistant", content: "hi" }],
  });
  const { session } = (await studio.get("/api/sessions/nohead")).json;
  assert.deepEqual(session.entries.map((e) => e.kind), ["assistant"], "the user turn was consumed as the prompt slot");
});

test("a hostile session id is sanitized, so the route stays inside the folder", async () => {
  const res = await studio.get("/api/sessions/%2e%2e%2f%2e%2e%2fsecret");
  assert.equal(res.status, 200);
  assert.equal(res.json.session.id, "2e2e2f2e2e2fsecret");
  const file = path.join(studio.root, ".agent", "sessions", "2e2e2f2e2e2fsecret.json");
  assert.ok(await fs.stat(file), "the session was created inside .agent/sessions");
});

test("POST /api/chat insists on a message", async () => {
  const empty = await studio.post("/api/chat", { sessionId: "mapped", message: "   " });
  assert.equal(empty.status, 400);
  assert.deepEqual(empty.json, { error: "Message is required" });
  const missing = await studio.post("/api/chat", {});
  assert.equal(missing.status, 400);
});

test("POST /api/reset rebuilds the session from today's context", async () => {
  await studio.seedSession({
    id: "wipe",
    title: "Long ago",
    loadedSkills: ["security-audit"],
    messages: [HEAD, { role: "user", content: "ancient question" }, { role: "assistant", content: "ancient answer" }],
  });
  const res = await studio.post("/api/reset", { sessionId: "wipe" });
  assert.equal(res.status, 200);
  assert.deepEqual(res.json, { ok: true, sessionId: "wipe" });
  const onDisk = await readJson(studio.ws.sessionFile("wipe"));
  assert.equal(onDisk.title, "New Session");
  assert.deepEqual(onDisk.loadedSkills, []);
  assert.equal(onDisk.messages.length, 1);
  assert.ok(onDisk.messages[0].content.includes("## Available Skills (Catalog Only)"));
});

test("PIN: /api/reset without a session id quietly resets the shared default", async () => {
  const res = await studio.post("/api/reset", {});
  assert.equal(res.status, 200);
  assert.equal(res.json.sessionId, "default");
  assert.ok(await fs.stat(studio.ws.sessionFile("default")));
});

test("an unknown route is the plain-text 404 the studio has always had", async () => {
  const res = await studio.get("/api/nope");
  assert.equal(res.status, 404);
  assert.equal(res.headers.get("content-type"), "text/plain");
  assert.equal(res.text, "Not Found");
  const post = await studio.post("/api/nope", { a: 1 });
  assert.equal(post.status, 404);
});

test("PIN: only /api/chat guards itself, so a malformed body takes the studio down", async () => {
  const wild = await startStudio({ llmBaseUrl: stub.baseUrl, workspace: { skills: null } });
  stray.push(wild.root);
  await assert.rejects(() =>
    fetch(`${wild.base}/api/reset`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: "{ not json",
    })
  );
  const code = await wild.waitForExit();
  assert.notEqual(code, 0, `the child reported exit ${code}`);
  assert.match(wild.errLog(), /SyntaxError|JSON/);
  await wild.stop().catch(() => {});
});
