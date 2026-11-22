// src/cli.js
import readline from "node:readline/promises";
import { stdin as input, stdout as output } from "node:process";
import { callLLM } from "./llm.js";

const SYSTEM_PROMPT = {
  role: "system",
  content:
    "You are a sharp, concise Node.js engineering assistant running in a developer terminal. Keep answers practical and direct.",
};

const MAX_HISTORY_MESSAGES = 20;

function trimMessages(messages) {
  if (messages.length <= MAX_HISTORY_MESSAGES + 1) return messages;
  return [messages[0], ...messages.slice(-MAX_HISTORY_MESSAGES)];
}

async function main() {
  const rl = readline.createInterface({ input, output });
  let messages = [SYSTEM_PROMPT];

  console.log("Local CLI Agent ready. Commands: /history, /clear, /exit\n");

  try {
    while (true) {
      const userText = (await rl.question("\nYou > ")).trim();
      if (!userText) continue;

      if (userText === "/exit") break;
      if (userText === "/clear") {
        messages = [SYSTEM_PROMPT];
        console.log("Conversation state cleared.");
        continue;
      }
      if (userText === "/history") {
        console.log(`Messages in context: ${messages.length} (including system prompt)`);
        continue;
      }

      messages.push({ role: "user", content: userText });
      messages = trimMessages(messages);

      const reply = await callLLM(messages);
      console.log(`\nAgent > ${reply}`);

      messages.push({ role: "assistant", content: reply });
    }
  } finally {
    rl.close();
  }
}

main().catch((err) => {
  console.error("\nCLI Error:", err.message);
  process.exit(1);
});
