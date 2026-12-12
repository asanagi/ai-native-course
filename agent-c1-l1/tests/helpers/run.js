// tests/helpers/run.js
// Spawns one of the sample's entry scripts (src/llm.js today, src/cli.js in lesson 1.2)
// as a real child process inside a throwaway workspace, with LLM_BASE_URL aimed at the
// local stub so nothing ever reaches a provider. Optional stdin lines are sent after the
// child has had a chance to boot, which is all lesson 1.1 needs (its script is one-shot).
import path from "node:path";
import { spawn } from "node:child_process";
import { PKG_ROOT } from "./workspace.js";

export function makeRunner(stub, { waitForPrompt = false } = {}) {
  return function run(ws, relEntry, { inputs = [], env = {}, unset = [], killAfter = 25000 } = {}) {
    const entry = path.join(PKG_ROOT, relEntry);
    return new Promise((resolve, reject) => {
      const childEnv = {
        ...process.env,
        LLM_BASE_URL: stub.baseUrl,
        LLM_API_KEY: "sk-test-123",
        LLM_MODEL: "stub-chat",
        ...env,
      };
      for (const name of unset) delete childEnv[name];

      const child = spawn(process.execPath, [entry], {
        cwd: ws.root,
        env: childEnv,
        windowsHide: true,
      });
      let out = "";
      let errOut = "";
      let closed = false;
      const killer = setTimeout(() => child.kill(), killAfter);
      child.stdin.on("error", () => {});
      child.stdout.setEncoding("utf8");
      child.stdout.on("data", (d) => {
        out += d;
      });
      child.stderr.setEncoding("utf8");
      child.stderr.on("data", (d) => {
        errOut += d;
      });

      const prompts = () => out.split("You > ").length - 1;
      const waitFor = (pred, label, ms = 15000) =>
        new Promise((res, rej) => {
          const started = Date.now();
          const tick = setInterval(() => {
            if (pred()) {
              clearInterval(tick);
              return res();
            }
            if (closed) {
              clearInterval(tick);
              return res();
            }
            if (Date.now() - started > ms) {
              clearInterval(tick);
              return rej(new Error(`timeout waiting for ${label}; out=${out} err=${errOut}`));
            }
          }, 25);
        });

      (async () => {
        if (!inputs.length) return child.stdin.end();
        if (waitForPrompt) await waitFor(() => prompts() >= 1, "the first prompt");
        for (const [i, line] of inputs.entries()) {
          child.stdin.write(`${line}\n`);
          if (waitForPrompt && i < inputs.length - 1) {
            await waitFor(() => prompts() >= i + 2, `the prompt after "${line}"`);
          }
        }
        child.stdin.end();
      })().catch(reject);

      child.on("error", reject);
      child.on("close", (code, signal) => {
        closed = true;
        clearTimeout(killer);
        // An interactive prompt has no trailing newline, so the first line after it is
        // glued to "You > "; split it back out the way the class-2 harness does.
        const lines = out.split(/\r?\n/).flatMap((l) => l.split("You > "));
        resolve({ code, signal, lines, out, errOut });
      });
    });
  };
}
