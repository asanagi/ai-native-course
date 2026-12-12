// tests/helpers/studio.js — boots the real src/server.js against a throwaway
// workspace so lesson 3.5 is tested through its actual HTTP surface. The child is
// preloaded with web_fixture.mjs (same offline shim the CLI suites use), and a
// session file can be seeded directly, which keeps extractSources() under test
// while the agent loop stays out of the picture.
import { spawn } from "node:child_process";
import net from "node:net";
import fs from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { makeWorkspace, writeIndex, removeWorkspace, PKG_ROOT } from "./workspace.js";
import { writeWebFixture } from "./fake_fetch.js";

const LOADER = path.join(PKG_ROOT, "tests", "helpers", "web_fixture.mjs");
const SESSIONS = ".agent/sessions";

function freePort() {
  return new Promise((resolve, reject) => {
    const probe = net.createServer();
    probe.listen(0, "127.0.0.1", () => {
      const port = probe.address().port;
      probe.close(() => resolve(port));
    });
    probe.on("error", reject);
  });
}

// A { system, user, assistant(tool_calls), tool } message list for seeding.
// Returns the two messages one tool call needs, so callers can nest them freely;
// writeSession() flattens one level.
export function toolStep(callId, name, args, output) {
  return [
    {
      role: "assistant",
      tool_calls: [{ id: callId, type: "function", function: { name, arguments: JSON.stringify(args) } }],
    },
    { role: "tool", tool_call_id: callId, content: output },
  ];
}

export async function writeSession(root, { id, messages = [], title = "fixture", loadedSkills = [] }) {
  const file = path.join(root, SESSIONS, `${id}.json`);
  await fs.mkdir(path.dirname(file), { recursive: true });
  await fs.writeFile(
    file,
    JSON.stringify(
      { id, title, updatedAt: "2026-01-01T00:00:00.000Z", messages: messages.flat(), loadedSkills },
      null,
      2
    ) + "\n",
    "utf8"
  );
  return file;
}

export async function readSessionFile(root, id) {
  return JSON.parse(await fs.readFile(path.join(root, SESSIONS, `${id}.json`), "utf8"));
}

export async function startStudio({
  llmBaseUrl,
  apiKey = "sk-test-123",
  model = "stub-chat",
  embeddingModel = "stub-embed-1",
  realDocs = true,
  realSkills = true,
  agentsMd = true,
  index = null,
  sessions = [],
  pages = null,
  // The offline shim is what keeps layers 1-3 deterministic; the live golden suite
  // has to reach the real internet, so it asks for an unpreloaded child.
  liveWeb = false,
} = {}) {
  const ws = await makeWorkspace({ realDocs, realSkills, agentsMd });
  await fs.cp(path.join(PKG_ROOT, "public"), path.join(ws.root, "public"), { recursive: true });
  if (index) await writeIndex(ws.root, index);
  for (const s of sessions) await writeSession(ws.root, s);
  await writeWebFixture(
    path.join(ws.root, "web_pages.json"),
    pages ?? {
      "https://example.com/": {
        body: "<html><body><h1>Example Domain</h1><p>Illustrative examples.</p></body></html>",
        contentType: "text/html; charset=utf-8",
      },
    }
  );
  const port = await freePort();
  const stdout = [];
  const stderr = [];
  // One env for both the studio and the indexer child: llm.js and rag.js snapshot
  // LLM_BASE_URL / LLM_API_KEY / EMBEDDING_MODEL at module load.
  const childEnv = {
    ...process.env,
    PORT: String(port),
    LLM_BASE_URL: llmBaseUrl,
    LLM_API_KEY: apiKey,
    LLM_MODEL: model,
    EMBEDDING_MODEL: embeddingModel,
    AC3_WEB_FIXTURE: path.join(ws.root, "web_pages.json"),
  };
  if (llmBaseUrl === undefined) delete childEnv.LLM_BASE_URL;
  const child = spawn(
    process.execPath,
    liveWeb
      ? [path.join(PKG_ROOT, "src", "server.js")]
      : [`--import=${pathToFileURL(LOADER).href}`, path.join(PKG_ROOT, "src", "server.js")],
    {
      cwd: ws.root,
      env: childEnv,
      stdio: ["ignore", "pipe", "pipe"],
      windowsHide: true,
    }
  );
  child.stdout.setEncoding("utf8");
  child.stdout.on("data", (d) => stdout.push(String(d)));
  child.stderr.setEncoding("utf8");
  child.stderr.on("data", (d) => stderr.push(String(d)));
  await new Promise((resolve, reject) => {
    const timer = setTimeout(
      () => reject(new Error(`studio did not report ready; stderr: ${stderr.join("")}`)),
      20000
    );
    child.stdout.on("data", (d) => {
      if (String(d).includes("running at")) {
        clearTimeout(timer);
        resolve();
      }
    });
    child.on("exit", (code) =>
      reject(new Error(`studio exited early with ${code}; stderr: ${stderr.join("")}`))
    );
  });

  const base = `http://127.0.0.1:${port}`;
  const call = async (method, route, body) => {
    const res = await fetch(`${base}${route}`, {
      method,
      headers: body === undefined ? {} : { "Content-Type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const text = await res.text();
    let json = null;
    try {
      json = JSON.parse(text);
    } catch {
      /* non-JSON responses stay raw for the caller */
    }
    return { status: res.status, text, json, headers: res.headers };
  };

  return {
    ws,
    base,
    stdout,
    stderr,
    root: ws.root,
    get: (route) => call("GET", route),
    post: (route, body) => call("POST", route, body ?? {}),
    seedSession: (s) => writeSession(ws.root, s),
    readSession: (id) => readSessionFile(ws.root, id),
    // Runs the shipped indexer inside the fixture workspace, exactly the way
    // `npm run index-docs` does, so the live suite builds a real embedding index.
    indexDocs: () =>
      new Promise((resolve, reject) => {
        const job = spawn(process.execPath, [path.join(PKG_ROOT, "src", "index_docs.js")], {
          cwd: ws.root,
          env: childEnv,
          stdio: ["ignore", "pipe", "pipe"],
          windowsHide: true,
        });
        let out = "";
        let err = "";
        job.stdout.on("data", (d) => (out += String(d)));
        job.stderr.on("data", (d) => (err += String(d)));
        job.on("error", reject);
        job.on("close", (code) =>
          code === 0 ? resolve(out.trim()) : reject(new Error(`index_docs exit ${code}: ${err || out}`))
        );
      }),
    indexPath: () => ws.indexPath(),
    writeIndex: (opts) => writeIndex(ws.root, opts),
    stop: async () => {
      child.kill();
      await new Promise((done) => {
        if (child.exitCode !== null) return done();
        const timer = setTimeout(done, 5000);
        child.once("exit", () => {
          clearTimeout(timer);
          done();
        });
      });
      for (let attempt = 0; attempt < 4; attempt++) {
        try {
          await removeWorkspace(ws.root);
          return;
        } catch (err) {
          if (attempt === 3) throw err;
          await new Promise((r) => setTimeout(r, 250));
        }
      }
    },
  };
}
