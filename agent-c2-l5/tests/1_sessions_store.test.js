// tests/1_sessions_store.test.js  (Layer 1 — lesson 2.5 delta: src/sessions.js)
// The 97 new lines persist chat histories as human-readable JSON, so these run against
// the real filesystem. SESSIONS_DIR is captured from process.cwd() at module load, hence
// the chdir before the import. Tests are ordered: the "no folder yet" case must run
// before anything creates .agent/sessions.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { makeWorkspace, removeWorkspace, writeMemories, PKG_ROOT } from "./helpers/workspace.js";

const ws = await makeWorkspace({});
process.chdir(ws.root);

const sessions = await import(pathToFileURL(path.join(PKG_ROOT, "src", "sessions.js")).href);
const { sanitizeSessionId, sessionPath, saveSession, createSession, loadSession, listSessions, SESSIONS_DIR } = sessions;

test.after(async () => {
  process.chdir(PKG_ROOT);
  await removeWorkspace(ws.root);
});

test("the store lives under .agent/sessions of the launch folder", () => {
  assert.equal(SESSIONS_DIR, path.join(ws.root, ".agent", "sessions"));
  assert.equal(sessionPath("s_1"), path.join(SESSIONS_DIR, "s_1.json"));
});

test("nothing exists yet, so the list is empty instead of an error", async () => {
  assert.deepEqual(await listSessions(), []);
});

test("an id keeps letters, digits, dashes and underscores", () => {
  assert.equal(sanitizeSessionId("s_mi7x9abc"), "s_mi7x9abc");
  assert.equal(sanitizeSessionId("chat-2026_01"), "chat-2026_01");
});

test("ids are sanitized before being joined, so a route param cannot escape", () => {
  const hostile = "../../etc/passwd";
  assert.equal(sanitizeSessionId(hostile), "etcpasswd");
  assert.ok(!sessionPath(hostile).includes(".."), sessionPath(hostile));
  assert.ok(sessionPath(hostile).startsWith(SESSIONS_DIR));
  assert.equal(sanitizeSessionId("a\\b/c:d"), "abcd");
});

test("PIN: an id made only of stripped characters silently becomes the shared default", () => {
  assert.equal(sanitizeSessionId("../../"), "default");
  assert.equal(sanitizeSessionId("..."), "default");
  assert.equal(sanitizeSessionId("%2e%2e%2f"), "2e2e2f", "an encoded traversal leaves inert litter");
  assert.equal(sanitizeSessionId(123), "123", "numbers are coerced");
});

test("saveSession writes inspectable JSON and returns what it stored", async () => {
  const saved = await saveSession({
    id: "alpha",
    messages: [{ role: "user", content: "Hello there" }],
    loadedSkills: ["security-audit"],
  });
  assert.equal(saved.id, "alpha");
  assert.equal(saved.title, "Hello there");
  assert.deepEqual(saved.loadedSkills, ["security-audit"]);
  assert.match(saved.updatedAt, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
  const raw = await fs.readFile(ws.sessionFile("alpha"), "utf8");
  assert.ok(raw.endsWith("}\n"), "the file ends with a newline like memory.json");
  assert.ok(raw.includes('\n  "id": "alpha",'), "two-space indent at the top level");
  assert.ok(raw.includes('\n      "role": "user",'), "six spaces for message fields inside the array");
  assert.deepEqual(JSON.parse(raw), saved);
});

test("a session without a history still stores empty arrays", async () => {
  const saved = await saveSession({ id: "bare" });
  assert.deepEqual(saved.messages, []);
  assert.deepEqual(saved.loadedSkills, []);
  assert.equal(saved.title, "New Session");
});

test("the title comes from the first user turn that carries text", async () => {
  const saved = await saveSession({
    id: "t1",
    messages: [
      { role: "system", content: "ignore me" },
      { role: "assistant", content: "" },
      { role: "user", content: "Remember that production API port is 9443." },
    ],
  });
  assert.equal(saved.title, "Remember that production API port is 9443.");
});

test("PIN: a whitespace-only user turn counts as content and yields a blank title", async () => {
  const saved = await saveSession({
    id: "t1b",
    messages: [{ role: "user", content: "   " }, { role: "user", content: "the real question" }],
  });
  assert.equal(saved.title, "", "m.content is truthy for a blank string, and trim() empties it");
  const listed = (await listSessions()).find((s) => s.id === "t1b");
  assert.equal(listed.title, "New Session", "the lister papers over it with the placeholder");
});

test("a multi-line first turn collapses to one readable line", async () => {
  const saved = await saveSession({
    id: "t2",
    messages: [{ role: "user", content: "line one\n   line two\tand three\n" }],
  });
  assert.equal(saved.title, "line one line two and three");
});

test("PIN: the title budget is 42 characters, so the lesson's own example is not cut", async () => {
  const whole = "Remember that production API port is 9443.";
  assert.equal(whole.length, 42);
  assert.equal((await saveSession({ id: "t3", messages: [{ role: "user", content: whole }] })).title, whole);
  const longer = whole + "7";
  assert.equal(
    (await saveSession({ id: "t4", messages: [{ role: "user", content: longer }] })).title,
    `${whole.slice(0, 39)}...`
  );
});

test("a caller-supplied title wins, unless it is the untouched placeholder", async () => {
  assert.equal(
    (await saveSession({ id: "t5", title: "Billing deep dive", messages: [{ role: "user", content: "hi" }] })).title,
    "Billing deep dive"
  );
  assert.equal(
    (await saveSession({ id: "t6", title: "New Session", messages: [{ role: "user", content: "hi" }] })).title,
    "hi",
    '"New Session" is re-derived from the transcript'
  );
});

test("saving the same id twice replaces the file, and the id is sanitized on the way", async () => {
  await saveSession({ id: "up../sert", messages: [{ role: "user", content: "first" }] });
  const second = await saveSession({ id: "up../sert", messages: [{ role: "user", content: "second" }] });
  assert.equal(second.id, "upsert");
  assert.equal(second.title, "second");
  assert.equal((await listSessions()).filter((s) => s.id === "upsert").length, 1);
  await fs.rm(sessionPath("upsert"), { force: true });
});

test("createSession opens with the assembled system prompt as messages[0]", async () => {
  const made = await createSession("boot");
  assert.equal(made.title, "New Session");
  assert.equal(made.messages.length, 1);
  assert.equal(made.messages[0].role, "system");
  assert.ok(made.messages[0].content.includes("## Available Skills (Catalog Only)"));
  assert.ok(made.messages[0].content.includes("Never suggest Express"));
});

test("the generated id is a base36 timestamp, so it sorts by creation", async () => {
  const a = await createSession();
  await new Promise((r) => setTimeout(r, 15));
  const b = await createSession();
  assert.match(a.id, /^s_[a-z0-9]+$/);
  assert.ok(a.id < b.id, `${a.id} then ${b.id}`);
  await fs.rm(sessionPath(a.id), { force: true });
  await fs.rm(sessionPath(b.id), { force: true });
});

test("loading a session that does not exist yet creates it", async () => {
  const loaded = await loadSession("fresh");
  assert.equal(loaded.id, "fresh");
  assert.equal(loaded.title, "New Session");
  assert.equal(loaded.messages.length, 1);
  assert.equal(loaded.loadedSkills.length, 0);
  assert.ok(await fs.stat(ws.sessionFile("fresh")));
});

test("the lesson's promise: a reload rebuilds messages[0] from live files", async () => {
  await saveSession({
    id: "old",
    title: "Old chat",
    messages: [
      { role: "system", content: "STALE PROMPT FROM LAST MONTH" },
      { role: "user", content: "what changed?" },
      { role: "assistant", content: "nothing yet" },
    ],
  });
  await writeMemories(ws, [
    { key: "production_api_port", value: "9443", category: "project", updatedAt: "2026-01-01T00:00:00.000Z" },
  ]);
  await ws.writeSkill("release-checklist", "---\nname: release-checklist\ndescription: Ship safely.\n---\n1. tag");
  const loaded = await loadSession("old");
  assert.ok(loaded.messages[0].content.includes("- [project] production_api_port: 9443"));
  assert.ok(loaded.messages[0].content.includes("- release-checklist: Ship safely."));
  assert.ok(!loaded.messages.some((m) => m.content === "STALE PROMPT FROM LAST MONTH"));
  assert.equal(loaded.messages[1].content, "what changed?", "the rest of the history is untouched");
  assert.equal(loaded.title, "Old chat", "a stored title survives the reload");
});

test("PIN: loadSession only rebuilds index 0, so a stale system note deeper in the log stays", async () => {
  await saveSession({
    id: "midrole",
    messages: [
      { role: "system", content: "old head" },
      { role: "system", content: "[Conversation Summary]:\n- folded earlier" },
      { role: "user", content: "hi" },
    ],
  });
  const loaded = await loadSession("midrole");
  assert.equal(loaded.messages.length, 3);
  assert.ok(loaded.messages[1].content.startsWith("[Conversation Summary]:"));
});

test("a stored transcript that is not an array is treated as empty", async () => {
  await ws.write(path.join(".agent", "sessions", "broken.json"), JSON.stringify({ id: "broken", title: "Kept", messages: "nope" }));
  const loaded = await loadSession("broken");
  assert.equal(loaded.messages.length, 1, "only the rebuilt system prompt");
  assert.equal(loaded.title, "Kept");
  assert.deepEqual(loaded.loadedSkills, []);
  await fs.rm(sessionPath("broken"), { force: true });
});

test("a stored title and transcript survive a reload, and deriveTitle fills the gap", async () => {
  await ws.write(
    path.join(".agent", "sessions", "quiet.json"),
    JSON.stringify({
      id: "quiet",
      updatedAt: "2025-05-05T05:05:05.005Z",
      messages: [{ role: "system", content: "old head" }, { role: "user", content: "quiet question" }],
    })
  );
  const loaded = await loadSession("quiet");
  assert.equal(loaded.title, "quiet question");
  assert.equal(loaded.updatedAt, "2025-05-05T05:05:05.005Z", "the read keeps the stored stamp");
});

test("PIN: index 0 is replaced blindly, so a transcript that starts with the user loses it", async () => {
  await ws.write(
    path.join(".agent", "sessions", "headless.json"),
    JSON.stringify({ id: "headless", messages: [{ role: "user", content: "my very first line" }] })
  );
  const loaded = await loadSession("headless");
  assert.equal(loaded.messages.length, 1);
  assert.equal(loaded.messages[0].role, "system");
  assert.equal(loaded.title, "New Session", "the erased turn cannot title the session");
  await fs.rm(sessionPath("headless"), { force: true });
});

test("PIN: a corrupt session file throws instead of being skipped", async () => {
  await ws.write(path.join(".agent", "sessions", "corrupt.json"), "{ not json");
  await assert.rejects(() => loadSession("corrupt"), SyntaxError);
  await assert.rejects(() => listSessions(), SyntaxError, "one bad file blanks the sidebar");
  await fs.rm(sessionPath("corrupt"), { force: true });
});

test("PIN: loadSession guards messages, but listSessions does not", async () => {
  await ws.write(path.join(".agent", "sessions", "badshape.json"), JSON.stringify({ id: "badshape", messages: "nope" }));
  assert.equal((await loadSession("badshape")).messages.length, 1, "the reader normalizes");
  await assert.rejects(() => listSessions(), TypeError, "the lister calls .filter on a string");
  await fs.rm(sessionPath("badshape"), { force: true });
});

test("the list ignores stray files and counts user turns", async () => {
  await ws.write(path.join(".agent", "sessions", "notes.txt"), "not a session");
  await saveSession({
    id: "busy",
    messages: [
      { role: "system", content: "s" },
      { role: "user", content: "one" },
      { role: "assistant", content: "a" },
      { role: "user", content: "two" },
    ],
  });
  const busy = (await listSessions()).find((s) => s.id === "busy");
  assert.equal(busy.turns, 2);
  assert.equal(busy.title, "one");
  assert.deepEqual(Object.keys(busy).sort(), ["id", "loadedSkills", "title", "turns", "updatedAt"]);
});

test("the list sorts newest first, which is what the left sidebar renders", async () => {
  await saveSession({ id: "newer", messages: [{ role: "user", content: "newest" }] });
  const list = await listSessions();
  assert.equal(list[0].id, "newer", JSON.stringify(list.map((s) => `${s.id}@${s.updatedAt}`)));
  const at = (id) => list.findIndex((s) => s.id === id);
  assert.ok(at("newer") < at("boot"), "the just-saved session leads");
  assert.ok(at("boot") < at("alpha"), JSON.stringify(list.map((s) => `${s.id}@${s.updatedAt}`)));
});

test("PIN: a file whose JSON omits id and title is still listed, from its filename", async () => {
  await ws.write(path.join(".agent", "sessions", "nameonly.json"), JSON.stringify({ messages: [] }));
  const listed = (await listSessions()).find((s) => s.id === "nameonly");
  assert.equal(listed.title, "New Session");
  assert.equal(listed.updatedAt, "");
  assert.equal(listed.turns, 0);
  await fs.rm(sessionPath("nameonly"), { force: true });
});
