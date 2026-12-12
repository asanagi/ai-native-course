// tests/helpers/serve.js
// Starts src/server.js as a real long-lived child process inside a throwaway workspace, aimed at
// the local stub provider, and hands back a tiny HTTP client for it. Unlike helpers/run.js (which
// waits for a process to exit), a server has to be killed, so every caller must await stop().
import net from "node:net";
import path from "node:path";
import { spawn } from "node:child_process";
import { PKG_ROOT } from "./workspace.js";

// Bind port 0 in-process to learn a free port, release it, and hope nothing steals it before the
// child binds. A race in theory, never observed in practice on a dev machine.
function freePort() {
  return new Promise((resolve, reject) => {
    const probe = net.createServer();
    probe.on("error", reject);
    probe.listen(0, "127.0.0.1", () => {
      const port = probe.address().port;
      probe.close(() => resolve(port));
    });
  });
}

export async function startServer({ ws, stub = null, env = {}, unset = [], entry = "src/server.js" }) {
  const port = await freePort();
  const childEnv = {
    ...process.env,
    PORT: String(port),
    ...env,
  };
  // No stub means "use whatever the reader has in .env", which is how the live golden runs.
  if (stub) {
    childEnv.LLM_BASE_URL = stub.baseUrl;
    childEnv.LLM_API_KEY = "sk-test-123";
    childEnv.LLM_MODEL = "stub-chat";
  }
  for (const name of unset) delete childEnv[name];

  const child = spawn(process.execPath, [path.join(PKG_ROOT, entry)], {
    cwd: ws.root,
    env: childEnv,
    windowsHide: true,
  });
  let out = "";
  let errOut = "";
  child.stdout.setEncoding("utf8");
  child.stdout.on("data", (d) => (out += d));
  child.stderr.setEncoding("utf8");
  child.stderr.on("data", (d) => (errOut += d));
  const exited = new Promise((resolve) => child.on("close", (code, signal) => resolve({ code, signal })));

  const base = `http://127.0.0.1:${port}`;
  const banner = `Local Agent Studio running at ${base}`;
  // Fail loudly instead of hanging: the banner means it is listening, an exit means it never will.
  await new Promise((resolve, reject) => {
    const started = Date.now();
    const tick = setInterval(() => {
      const fail = (message) => {
        clearInterval(tick);
        reject(new Error(message));
      };
      if (out.includes(banner)) {
        clearInterval(tick);
        resolve();
      } else if (child.exitCode !== null || child.signalCode !== null) {
        fail(`server exited before listening ${JSON.stringify({ code: child.exitCode, signal: child.signalCode })}; err=${errOut}`);
      } else if (Date.now() - started > 15000) {
        fail(`server never announced itself; out=${out} err=${errOut}`);
      }
    }, 25);
  });

  const send = async (method, route) => {
    const res = await fetch(base + route, { method });
    const text = await res.text();
    let json = null;
    try {
      json = JSON.parse(text);
    } catch {
      /* non-JSON body, which the caller asserts on */
    }
    return {
      status: res.status,
      ok: res.ok,
      contentType: res.headers.get("content-type"),
      text,
      json,
    };
  };

  return {
    port,
    base,
    get out() {
      return out;
    },
    get errOut() {
      return errOut;
    },
    get: (route) => send("GET", route),
    post: (route) => send("POST", route),
    exited,
    async stop() {
      if (child.exitCode === null && child.signalCode === null) child.kill();
      return exited;
    },
  };
}
