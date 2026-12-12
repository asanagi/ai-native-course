// tests/helpers/cli.js
// Drives the real src/cli.js as a child process inside a throwaway workspace, with
// LLM_BASE_URL pointed at the local stub so nothing reaches a provider.
import path from "node:path";
import { spawn } from "node:child_process";
import { PKG_ROOT } from "./workspace.js";

export function makeCliRunner(stub) {
  const cliPath = path.join(PKG_ROOT, "src", "cli.js");
  return function runCli(ws, inputs, extraEnv = {}, { killAfter = 25000 } = {}) {
    return new Promise((resolve, reject) => {
      const child = spawn(process.execPath, [cliPath], {
        cwd: ws.root,
        env: {
          ...process.env,
          LLM_BASE_URL: stub.baseUrl,
          LLM_API_KEY: "sk-test-123",
          LLM_MODEL: "stub-chat",
          ...extraEnv,
        },
        windowsHide: true,
      });
      let out = "";
      let errOut = "";
      let closed = false;
      const killer = setTimeout(() => child.kill(), killAfter);
      // If the process dies mid-session (a compaction outage exits 1) the remaining
      // writes hit a closed pipe; the run should still report what it printed.
      child.stdin.on("error", () => {});
      child.stdout.setEncoding("utf8");
      child.stdout.on("data", (d) => {
        out += d;
      });
      child.stderr.setEncoding("utf8");
      child.stderr.on("data", (d) => {
        errOut += d;
      });
      // rl.question only listens for one line at a time: anything typed while the
      // agent is still replying is emitted with no listener and lost. So feed one
      // line and wait for the loop to re-arm (its "You > " prompt reappears)
      // before sending the next one.
      const prompts = () => out.split("You > ").length - 1;
      const waitFor = (pred, label) =>
        new Promise((res, rej) => {
          const started = Date.now();
          const tick = setInterval(() => {
            if (pred()) {
              clearInterval(tick);
              return res();
            }
            if (Date.now() - started > 15000 || closed) {
              clearInterval(tick);
              if (closed) return res();
              return rej(new Error(`timeout waiting for ${label}; out=${out}`));
            }
          }, 25);
        });
      (async () => {
        await waitFor(() => prompts() >= 1, "the first prompt");
        for (const [i, line] of inputs.entries()) {
          child.stdin.write(`${line}\n`);
          await waitFor(() => prompts() >= i + 2, `the prompt after "${line}"`);
        }
        child.stdin.end();
      })().catch(reject);
      child.on("error", reject);
      child.on("close", (code) => {
        closed = true;
        clearTimeout(killer);
        // readline's "\nYou > " prompt has no trailing newline, so the first line of
        // each reply is glued to it; cut the captured stream back into real lines.
        const lines = out.split(/\r?\n/).flatMap((l) => l.split("You > "));
        resolve({ code, lines, out, errOut });
      });
    });
  };
}

// The lines a slash command printed: everything from its header down to the next
// "You > " re-armed prompt (which the runner already stripped out). The stream ends in
// blank lines, so the first empty line closes the block too.
export function blockAfter(lines, header) {
  const start = lines.findIndex((l) => l.startsWith(header));
  if (start === -1) return null;
  const out = [lines[start]];
  for (const line of lines.slice(start + 1)) {
    if (line.trim() === "") break;
    if (line.startsWith("Agent > ") || line.startsWith("  [Compaction]")) break;
    out.push(line);
  }
  return out;
}
