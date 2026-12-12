// tests/helpers/studio.js — boots the real src/server.js as a child process inside a
// throwaway workspace with PORT pointed at a free loopback port, so lesson 2.5 is tested
// through the same HTTP surface the browser uses. LLM_BASE_URL can point at the local
// stub (offline layers) or at a real provider (the opt-in LIVE_LLM golden).
import { spawn } from "node:child_process";
import net from "node:net";
import path from "node:path";
import { makeWorkspace, removeWorkspace, writeSessionFile, memoryFile, readJson, PKG_ROOT } from "./workspace.js";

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

export async function startStudio({ llmBaseUrl, apiKey = "sk-test-123", model = "stub-chat", workspace = {} } = {}) {
  const ws = await makeWorkspace(workspace);
  return boot(ws, { llmBaseUrl, apiKey, model, removeOnStop: true });
}

// Restarting Node is the lesson's headline claim, so a second handle has to serve the very
// same folder. restartStudio shuts the first child down and boots again inside its workspace;
// the new handle's stop() leaves the directory to the original handle, which owns the cleanup.
export async function restartStudio(prev, { llmBaseUrl, apiKey = "sk-test-123", model = "stub-chat" } = {}) {
  const gone = new Promise((done) => prev.child.once("exit", done));
  prev.child.kill();
  await Promise.race([gone, new Promise((done) => setTimeout(done, 8000))]);
  return boot(prev.ws, { llmBaseUrl, apiKey, model, removeOnStop: false });
}

async function boot(ws, { llmBaseUrl, apiKey, model, removeOnStop }) {
  const port = await freePort();
  const stdout = [];
  const stderr = [];
  const child = spawn(process.execPath, [path.join(PKG_ROOT, "src", "server.js")], {
    cwd: ws.root,
    env: {
      ...process.env,
      PORT: String(port),
      LLM_BASE_URL: llmBaseUrl,
      LLM_API_KEY: apiKey,
      LLM_MODEL: model,
    },
    stdio: ["ignore", "pipe", "pipe"],
    windowsHide: true,
  });
  child.stdout.setEncoding("utf8");
  child.stdout.on("data", (d) => stdout.push(String(d)));
  child.stderr.setEncoding("utf8");
  child.stderr.on("data", (d) => stderr.push(String(d)));
  await new Promise((resolve, reject) => {
    const timer = setTimeout(
      () => reject(new Error(`studio never reported ready; stderr: ${stderr.join("")}`)),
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
      /* non-JSON bodies (the HTML page) stay raw for the caller */
    }
    return { status: res.status, text, json, headers: res.headers };
  };

  return {
    ws,
    root: ws.root,
    base,
    child,
    log: () => stdout.join(""),
    errLog: () => stderr.join(""),
    // Routes outside the chat handler have no guard, so a throwing lookup surfaces as
    // an unhandled rejection that kills the child. Tests assert on this.
    waitForExit: (ms = 8000) =>
      new Promise((resolve, reject) => {
        if (child.exitCode !== null) return resolve(child.exitCode);
        const timer = setTimeout(() => reject(new Error(`studio still alive after ${ms}ms`)), ms);
        child.once("exit", (code) => {
          clearTimeout(timer);
          resolve(code);
        });
      }),
    get: (route) => call("GET", route),
    post: (route, body) => call("POST", route, body ?? {}),
    seedSession: (s) => writeSessionFile(ws, s),
    readSession: (id) => readJson(ws.sessionFile(id)),
    readMemories: () => readJson(memoryFile(ws)),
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
      if (!removeOnStop) return;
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
