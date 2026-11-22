// src/cli.js
import readline from "node:readline/promises";
import { stdin as input, stdout as output } from "node:process";
import { runAgentTurn } from "./agent.js";

const SYSTEM_PROMPT = {
  role: "system",
  content:
    "You are a local Node.js engineering assistant. Use your tools to inspect files and check local time instead of guessing.",
};

async function main() {
  const rl = readline.createInterface({ input, output });
  let messages = [SYSTEM_PROMPT];
  console.log("Tool-Enabled CLI Agent ready. Commands: /history, /clear, /exit\n");

  try {
    while (true) {
      const userText = (await rl.question("\nYou > ")).trim();
      if (!userText) continue;
      if (userText === "/exit") break;
      if (userText === "/clear") {
        messages = [SYSTEM_PROMPT];
        console.log("Cleared.");
        continue;
      }
      if (userText === "/history") {
        console.log(`Messages in context: ${messages.length} (including system prompt)`);
        continue;
      }

      messages.push({ role: "user", content: userText });

      const reply = await runAgentTurn({
        messages,
        onEvent(ev) {
          if (ev.type === "tool_start") {
            console.log(`  [Tool] ${ev.name}(${ev.args})`);
          } else if (ev.type === "tool_end") {
            const preview = ev.output.split("\n")[0].slice(0, 80);
            console.log(`  [Result] ${preview}`);
          }
        },
      });
      console.log(`\nAgent > ${reply}`);
    }
  } finally {
    rl.close();
  }
}

main().catch((err) => {
  console.error("Error:", err.message);
  process.exit(1);
});
