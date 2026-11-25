// src/cli.js
import readline from "node:readline/promises";
import { stdin as input, stdout as output } from "node:process";
import { runAgentTurn } from "./agent.js";
import { compactMessages, isSummaryMessage } from "./compaction.js";

const SYSTEM_PROMPT = {
  role: "system",
  content:
    "You are a local Node.js engineering assistant. Use your tools to inspect files and check local time instead of guessing.",
};

async function main() {
  const rl = readline.createInterface({ input, output });
  let messages = [SYSTEM_PROMPT];
  console.log("Compacting CLI Agent ready. Commands: /history, /compact, /clear, /exit\n");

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
        console.log(`Messages in context (${messages.length}):`);
        messages.forEach((m, i) => {
          const badge = isSummaryMessage(m) ? " [SUMMARY]" : "";
          const names = (m.tool_calls || []).map((c) => c.function.name).join(", ");
          const body = (m.content || `[tool_calls: ${names}]`).replace(/\s+/g, " ");
          const preview = body.length > 64 ? body.slice(0, 64) + "..." : body;
          console.log(`  [${i}] ${m.role}${badge}: ${preview}`);
        });
        continue;
      }
      if (userText === "/compact") {
        const beforeCount = messages.length;
        messages = await compactMessages(messages, { maxMessages: 2, keepRecent: 2 });
        console.log(`  [Compaction] Compressed ${beforeCount} messages into ${messages.length}.`);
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

      const beforeCount = messages.length;
      messages = await compactMessages(messages, { maxMessages: 6, keepRecent: 2 });
      if (messages.length < beforeCount) {
        console.log(`  [Compaction] Compressed ${beforeCount} messages into ${messages.length}.`);
      }
    }
  } finally {
    rl.close();
  }
}

main().catch((err) => {
  console.error("Error:", err.message);
  process.exit(1);
});
