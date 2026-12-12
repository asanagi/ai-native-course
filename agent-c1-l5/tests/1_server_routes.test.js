// tests/1_server_routes.test.js  (Layer 1 — src/server.js over a real socket)
// The whole lesson-1.5 delta is one HTTP surface, so this file boots the shipped server as a child
// process against the stub provider and talks to it exactly the way the browser page will.
import test, { before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";
import { makeWorkspace, removeWorkspace, readShipped, PKG_ROOT } from "./helpers/workspace.js";
import { startStubLLM } from "./helpers/stub_llm.js";
import { startServer } from "./helpers/serve.js";

const stub = await startStubLLM();
let ws;
let srv;

before(async () => {
  ws = await makeWorkspace();
  srv = await startServer({ ws, stub });
});
after(async () => {
  if (srv) await srv.stop();
  await removeWorkspace(ws.root);
  await stub.close();
});

test("npm run web is the third script, and the audit script lost its repo- prefix", async () => {
  const pkg = JSON.parse(await readShipped("package.json"));
  assert.deepEqual(Object.keys(pkg.scripts), ["cli", "audit", "web"]);
  assert.equal(pkg.scripts.web, "node --env-file=.env src/server.js");
});

test("the server announces the URL the page tells you to open", async () => {
  assert.ok(srv.out.includes(`Local Agent Studio running at http://127.0.0.1:${srv.port}`), srv.out);
  assert.equal(srv.out.trim().split(String.fromCharCode(10)).length, 1, "nothing else on stdout");
});

test("GET / is the studio page, byte for byte", async () => {
  const res = await srv.get("/");
  assert.equal(res.status, 200);
  assert.equal(res.contentType, "text/html; charset=utf-8");
  assert.equal(res.text, await readShipped("public/index.html"));
});

test("only the exact root path serves the page", async () => {
  for (const route of ["/index.html", "/public/index.html", "/src/server.js", "/favicon.ico"]) {
    const res = await srv.get(route);
    assert.deepEqual([res.status, res.contentType, res.text], [404, "text/plain", "Not Found"], route);
  }
});

test("the routes are method-pinned", async () => {
  // The three routes each test req.method, so everything else falls through to the 404 tail.
  assert.equal((await srv.get("/api/reset")).status, 404);
  assert.equal((await srv.post("/api/chat?message=hi")).status, 404);
  assert.equal((await srv.post("/")).status, 404);
  assert.equal((await srv.get("/api/nope")).status, 404);
});

test("an empty message is rejected before the provider is contacted", async () => {
  stub.reset();
  for (const route of ["/api/chat", "/api/chat?message=", "/api/chat?message=%20%20%20", "/api/chat?other=hi"]) {
    const res = await srv.get(route);
    assert.deepEqual([res.status, res.contentType, res.json], [400, "application/json", { error: "Message is required" }], route);
  }
  assert.deepEqual(stub.requests, []);
});

test("POST /api/reset answers ok and never calls the model", async () => {
  stub.reset();
  const res = await srv.post("/api/reset");
  assert.deepEqual([res.status, res.contentType, res.json], [200, "application/json", { ok: true }]);
  assert.deepEqual(stub.requests, []);
});

test("PIN: a reset response carries no history count, so the page can only clear its own DOM", async () => {
  // The server owns the transcript and /api/chat has no session id, so a second browser tab would
  // keep talking into the first tab's conversation. The body proves there is no session concept.
  const res = await srv.post("/api/reset");
  assert.deepEqual(Object.keys(res.json), ["ok"]);
});

test("the page it serves is read relative to process.cwd(), not the file's own folder", async () => {
  // PUBLIC_HTML is resolved at module load, and the child runs inside the throwaway workspace, so
  // a doctored public/index.html there is what a browser would get. That is why the fixture copy of
  // public/ exists at all.
  const other = await makeWorkspace({ "public/index.html": "<html>fixture page</html>" });
  try {
    const srv2 = await startServer({ ws: other, stub });
    try {
      const res = await srv2.get("/");
      assert.equal(res.text, "<html>fixture page</html>");
      // The sample's own file is untouched by any of this.
      assert.ok((await readShipped("public/index.html")).includes("Local Agent Studio"));
    } finally {
      await srv2.stop();
    }
  } finally {
    await removeWorkspace(other.root);
  }
});

test("PIN: there is no error handling on the file route, so a missing public/ kills the server", async () => {
  // fs.readFile throws inside the async handler; nothing catches it, Node reports an unhandled
  // rejection and the whole process goes down rather than answering 500.
  const broken = await makeWorkspace();
  await broken.remove("public");
  const srv3 = await startServer({ ws: broken, stub });
  try {
    let status = null;
    try {
      status = (await srv3.get("/")).status;
    } catch {
      status = "connection refused";
    }
    const exit = await srv3.exited;
    assert.notEqual(exit.code, 0, JSON.stringify(exit));
    assert.match(srv3.errOut, /ENOENT.*index\.html|no such file or directory/i, srv3.errOut.slice(-400));
    assert.equal(status === 200, false, String(status));
  } finally {
    await removeWorkspace(broken.root);
  }
});

test("the server is unchanged where the core engine lives", async (t) => {
  // Lesson 1.5 promises "zero changes to agent.js, llm.js, or tools.js" - check all six files it
  // inherits from 1.3/1.4 rather than trusting the prose.
  const previous = path.resolve(PKG_ROOT, "..", "agent-c1-l4", "src");
  try {
    await fs.stat(previous);
  } catch {
    t.skip("agent-c1-l4 is not checked out beside this sample");
    return;
  }
  for (const name of ["agent.js", "llm.js", "tools.js", "cli.js", "validate.js", "structured_agent.js"]) {
    const here = (await readShipped(`src/${name}`)).replace(/\r\n/g, "\n");
    const there = (await fs.readFile(path.join(previous, name), "utf8")).replace(/\r\n/g, "\n");
    assert.equal(here, there, `${name} changed between 1.4 and 1.5`);
  }
  assert.deepEqual((await fs.readdir(path.join(PKG_ROOT, "src"))).sort(), [
    "agent.js", "cli.js", "llm.js", "server.js", "structured_agent.js", "tools.js", "validate.js",
  ]);
});
