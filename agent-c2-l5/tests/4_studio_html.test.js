// tests/4_studio_html.test.js  (Layer 2 — lesson 2.5 delta: public/index.html)
// The three-pane studio is 178 lines of template string and DOM calls with no test hooks,
// so this layer reads the shipped page the way a browser would parse it: every element id
// the script grabs, every route it fetches, every class the server can emit, and the order
// of the statements that implement the lesson's reload promise.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";
import { PKG_ROOT } from "./helpers/workspace.js";

const page = await fs.readFile(path.join(PKG_ROOT, "public", "index.html"), "utf8");
const serverSrc = await fs.readFile(path.join(PKG_ROOT, "src", "server.js"), "utf8");
const script = page.slice(page.indexOf("<script>") + 8, page.lastIndexOf("</script>"));
const styles = page.slice(page.indexOf("<style>"), page.indexOf("</style>"));
const at = (needle) => script.indexOf(needle);

test("the studio stays a single self-contained document", () => {
  assert.match(page, /^<!doctype html>\n<html lang="en">/);
  assert.ok(!page.includes("<script src"), "no external script tag");
  assert.ok(!/\bimport\s|\brequire\(/.test(script), "no module loader in the page");
  for (const banned of ["react", "vue", "angular", "jquery", "tailwind", "axios"]) {
    assert.ok(!page.toLowerCase().includes(banned), `${banned} crept into the studio`);
  }
  assert.equal((page.match(/<style>/g) || []).length, 1, "one inline stylesheet");
});

test("the workspace is one grid with sessions left, chat center, drawer right", () => {
  assert.ok(styles.includes("grid-template-columns: 270px 1fr 340px"), "the three panes");
  const sessions = at2(page, "<aside>");
  const center = at2(page, '<section class="center">');
  const drawer = at2(page, '<aside class="drawer">');
  assert.ok(sessions < center && center < drawer, `source order: ${sessions}, ${center}, ${drawer}`);
  assert.ok(page.includes('<main id="log"></main>'), "the chat pane scrolls inside main#log");
  assert.ok(page.includes('<input id="promptInput"'), "and the composer is a real input");
});

test("every element the script reaches for is in the markup", () => {
  const ids = [...script.matchAll(/getElementById\("([^"]+)"\)/g)].map((m) => m[1]);
  assert.deepEqual(
    [...new Set(ids)].sort(),
    [
      "activeSessionBadge",
      "chatForm",
      "log",
      "memoryCount",
      "memoryList",
      "newSessionBtn",
      "promptInput",
      "resetBtn",
      "sessionList",
      "skillCount",
      "skillList",
    ]
  );
  for (const id of new Set(ids)) {
    assert.ok(page.includes(`id="${id}"`), `#${id} is used but never declared`);
  }
});

test("the drawer headings name the exact files they mirror", () => {
  assert.ok(page.includes("Saved Memories (.agent/memory.json)"));
  assert.ok(page.includes("Skills Drawer (skills/*/SKILL.md)"));
  assert.ok(page.includes(".agent/sessions/ + memory.json"), "the header pill states the store");
  assert.ok(page.includes("Stateful Agent Studio"), "and the title says stateful");
});

test("every route the page fetches is a route the server answers", () => {
  const routes = [...new Set([...script.matchAll(/fetch\(\s*[`"]([^`"$]+)/g)].map((m) => m[1]))].sort();
  assert.deepEqual(routes, ["/api/chat", "/api/reset", "/api/sessions", "/api/sessions/", "/api/state"]);
  for (const route of routes) {
    const guarded =
      serverSrc.includes(`url.pathname === "${route}"`) ||
      serverSrc.includes(`url.pathname.startsWith("${route}")`);
    assert.ok(guarded, `the page calls ${route}, but src/server.js has no such route`);
    assert.ok(route.startsWith("/"), `${route} would leave the origin`);
  }
});

test("each entry kind the server emits has a bubble style", () => {
  // The four kinds src/server.js's toDisplayEntries can produce, and nothing else.
  const kinds = [...serverSrc.matchAll(/entries\.push\(\{\s*kind: "(\w+)"/g)].map((m) => m[1]);
  const bare = [...serverSrc.matchAll(/kind: "(\w+)"/g)].map((m) => m[1]);
  assert.deepEqual(bare.sort(), ["assistant", "summary", "tool", "user"], `pushed: ${kinds}`);
  for (const kind of bare) {
    assert.match(styles, new RegExp(`\\.${kind}\\s*\\{`), `.${kind} has no rule`);
  }
  assert.match(styles, /\.msg\s*\{/, "appendBox always adds the msg base class");
  assert.ok(script.includes("appendBox(`msg ${entry.kind}`"), "the kind becomes the class directly");
});

test("a reload redraws from the server transcript instead of appending to it", () => {
  const clear = at("log.replaceChildren()");
  const loop = at("for (const entry of session.entries || [])");
  assert.ok(clear >= 0 && loop > clear, "the log is emptied before the entries are drawn");
  assert.ok(at("renderSessions(sessions || [])") > loop, "and the sidebar is rebuilt from the list");
  assert.ok(at("await refreshDrawer()") > loop, "and the drawer from /api/state");
});

test("the LOADED pill follows the session's loadedSkills", () => {
  assert.ok(script.includes("loadedSkills.includes(s.name)"), "the badge source is the session");
  assert.ok(script.includes('badge.textContent = "LOADED"'));
  assert.ok(script.includes('badge.className = "tag-loaded"') || script.includes('badge.className = "tag-loaded";'));
  assert.match(styles, /\.card\.loaded\s*\{\s*border-color:\s*#10b981/, "the emerald outline");
  assert.match(styles, /\.tag-loaded\s*\{/);
});

test("a tool card prints name, args and a capped result preview", () => {
  assert.ok(script.includes('label.textContent = "Tool: "'), "the label the lesson shows");
  assert.ok(script.includes('resLabel.textContent = "\\nResult: "'));
  assert.ok(script.includes("out.slice(0, 220)"), "220 chars, wider than the CLI's 80");
  assert.ok(script.includes('out.length > 220 ? "..." : ""'), "and it says so with an ellipsis");
  assert.ok(script.includes("`Tool: `") === false, "the label is textContent, never markup");
});

test("the address bar bookmarks the active session, symmetrically", () => {
  assert.ok(script.includes('new URLSearchParams(location.search).get("session")'), "read on load");
  assert.ok(
    script.includes("history.replaceState(null, \"\", `?session=${encodeURIComponent(id)}`)"),
    "written on switch with the same encoding the reader decodes"
  );
});

test("a stale ?session= id falls back to the newest session instead of a blank pane", () => {
  assert.ok(
    script.includes("sessions.find((s) => s.id === currentSessionId)?.id || sessions[0]?.id"),
    "the boot routine validates the bookmarked id against the list"
  );
  assert.ok(script.includes("if (targetId) await selectSession(targetId)"));
});

test("reset defers to the server and then re-reads the transcript", () => {
  const handler = script.slice(at("resetBtn.addEventListener"), at("form.addEventListener"));
  assert.ok(handler.includes('fetch("/api/reset"'));
  assert.ok(handler.includes("JSON.stringify({ sessionId: currentSessionId })"), "the right session");
  assert.ok(handler.includes("await selectSession(currentSessionId)"), "the pane is rebuilt, not edited");
  assert.ok(!handler.includes("log.replaceChildren()"), "the page never invents an empty transcript");
});

test("PIN: the user bubble is optimistic, so a failed turn still prints it locally", () => {
  const bubble = at('appendBox("msg user", message)');
  const send = at('fetch("/api/chat"');
  assert.ok(bubble >= 0 && send > bubble, "the bubble is drawn before the request is made");
  assert.ok(script.includes("if (!res.ok) return appendBox(\"tool\", `Error: ${data.error || res.statusText}`)"));
  assert.ok(at("statusEl.remove()") < at("for (const step of data.steps || [])"), "the spinner line goes first");
});

test("PIN: model and memory text only ever reaches the DOM as text", () => {
  const hits = page.match(/innerHTML/g) || [];
  assert.equal(hits.length, 1, "one static skeleton and nothing else");
  const skeleton = page.slice(page.indexOf("card.innerHTML = `") + 17, page.indexOf(";", page.indexOf("card.innerHTML = `")));
  assert.ok(!skeleton.includes("${"), "the skeleton interpolates nothing");
  assert.ok((page.match(/textContent/g) || []).length >= 12, "everything else is textContent");
});

test("session rows are buttons that select by id, with the meta line the lesson reads out", () => {
  assert.ok(script.includes('document.createElement("button")'), "keyboard-reachable rows");
  assert.ok(script.includes('btn.type = "button"'), "and they never submit the form");
  assert.ok(script.includes('btn.addEventListener("click", () => selectSession(s.id))'));
  assert.ok(script.includes('btn.className = s.id === currentSessionId ? "session-item active" : "session-item"'));
  assert.ok(script.includes("${s.id} · ${s.turns} turn(s)"), "`<id> · N turn(s)` under the title");
  assert.match(styles, /\.session-item\.active\s*\{/);
});

function at2(haystack, needle) {
  const i = haystack.indexOf(needle);
  assert.ok(i >= 0, `${needle} is missing from the page`);
  return i;
}
