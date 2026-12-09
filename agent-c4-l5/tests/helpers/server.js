// tests/helpers/server.js — boots the real src/server.js against a fixture
// workspace. Pass a stub LLM base URL for deterministic layers, or a live
// provider URL for the golden vision checks.
import { spawn } from "node:child_process";
import net from "node:net";
import fs from "node:fs/promises";
import path from "node:path";
import { makeWorkspace, removeWorkspace, PKG_ROOT } from "./workspace.js";

const REAL_DIAGRAM = path.join(PKG_ROOT, "assets", "architecture-diagram.png");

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

export async function startFixtureServer({ llmBaseUrl, apiKey = "test-key", model = "stub-model", realDiagram = false } = {}) {
  const ws = await makeWorkspace();
  // GET / resolves public/index.html relative to cwd, so the fixture needs it.
  await fs.cp(path.join(PKG_ROOT, "public"), path.join(ws.root, "public"), { recursive: true });
  if (realDiagram) {
    // Replace the 1x1 placeholder with the 170 KB diagram the lesson shows,
    // so live tests exercise real image bytes.
    await fs.copyFile(REAL_DIAGRAM, ws.png);
  }
  const port = await freePort();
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
  child.stderr.on("data", (d) => stderr.push(String(d)));
  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`server did not report ready; stderr: ${stderr.join("")}`)), 20000);
    child.stdout.on("data", (d) => {
      if (String(d).includes("running at")) {
        clearTimeout(timer);
        resolve();
      }
    });
    child.on("exit", (code) => reject(new Error(`server exited early with ${code}; stderr: ${stderr.join("")}`)));
  });
  return {
    ws,
    base: `http://127.0.0.1:${port}`,
    stderr,
    stop: async () => {
      child.kill();
      // On Windows the child's cwd locks the fixture directory, so removal must
      // wait for the process to actually exit (or the test runner hangs).
      await new Promise((done) => {
        if (child.exitCode !== null) return done();
        const timer = setTimeout(done, 5000);
        child.once("exit", () => {
          clearTimeout(timer);
          done();
        });
      });
      let lastErr;
      for (let attempt = 0; attempt < 4; attempt++) {
        try {
          await removeWorkspace(ws.root);
          return;
        } catch (err) {
          lastErr = err;
          await new Promise((r) => setTimeout(r, 250));
        }
      }
      throw lastErr;
    },
  };
}
