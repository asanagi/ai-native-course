// src/cli.js
import readline from "node:readline/promises";
import { stdin as input, stdout as output } from "node:process";
import { runAgentTurn } from "./agent.js";
import { compactMessages, isSummaryMessage } from "./compaction.js";
import { buildSystemPrompt, loadWorkspaceRules } from "./context.js";
import { readMemories } from "./memory.js";
import { readRagIndex } from "./rag.js";
import { listSkills } from "./skills.js";

async function main() {
  const rl = readline.createInterface({ input, output });
  let messages = [await buildSystemPrompt()];
  const rules = await loadWorkspaceRules();
  const existing = await readMemories();
  const skills = await listSkills();
  const ragIndex = await readRagIndex();
  const badge = rules.found ? "AGENTS.md" : "none";
  const ragCount = ragIndex ? `${ragIndex.chunkCount} chunks` : "not indexed";
  console.log(
    `RAG Agent Ready. Rules: ${badge} | Skills: ${skills.length} | Memories: ${existing.length} | RAG: ${ragCount}.`
  );
  console.log(
    "Commands: /rag, /skills, /context, /memories, /history, /compact, /clear, /exit\n"
  );

  try {
    while (true) {
      const userText = (await rl.question("\nYou > ")).trim();
      if (!userText) continue;
      if (userText === "/exit") break;
      if (userText === "/clear") {
        messages = [await buildSystemPrompt()];
        console.log("Cleared (context reloaded).");
        continue;
      }
      if (userText === "/rag") {
        const idx = await readRagIndex();
        if (!idx) {
          console.log("No .agent/rag_index.json found. Run: npm run index-docs");
        } else {
          console.log(
            `RAG Index: ${idx.chunkCount} chunks across ${idx.fileCount} files (${idx.dimensions} dims, ${idx.model}).`
          );
        }
        continue;
      }
      if (userText === "/context") {
        const text = messages[0].content;
        console.log(`System context (${text.length} chars):\n${text}`);
        continue;
      }
      if (userText === "/skills") {
        const found = await listSkills();
        if (!found.length) {
          console.log("No skills found in skills/*/SKILL.md.");
        } else {
          console.log(`Available skills (${found.length}):`);
          found.forEach((s) => console.log(`  - ${s.name}: ${s.description}`));
        }
        continue;
      }
      if (userText === "/memories") {
        const items = await readMemories();
        if (!items.length) {
          console.log("No persistent memories saved in .agent/memory.json.");
        } else {
          console.log(`Persistent memories (${items.length}):`);
          items.forEach((m) => console.log(`  - [${m.category}] ${m.key}: ${m.value}`));
        }
        continue;
      }
      if (userText === "/history") {
        console.log(`Messages in context (${messages.length}):`);
        messages.forEach((m, i) => {
          const b = isSummaryMessage(m) ? " [SUMMARY]" : "";
          const names = (m.tool_calls || []).map((c) => c.function.name).join(", ");
          const body = (m.content || `[tool_calls: ${names}]`).replace(/\s+/g, " ");
          const preview = body.length > 64 ? body.slice(0, 64) + "..." : body;
          console.log(`  [${i}] ${m.role}${b}: ${preview}`);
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
        onApproval: async ({ name, preview }) => {
          // Print the +/- diff preview with ANSI color, then pause for a call.
          console.log(`\n=== Diff Preview: ${name} ===`);
          preview.split("\n").forEach((line) => {
            if (line.startsWith("+")) console.log(`\x1b[32m${line}\x1b[0m`);
            else if (line.startsWith("-")) console.log(`\x1b[31m${line}\x1b[0m`);
            else console.log(line);
          });
          const answer = (await rl.question("\nApprove this change? [y/n/f] ")).trim().toLowerCase();
          if (answer === "y") return { approved: true };
          if (answer === "f") {
            const feedback = (await rl.question("Feedback / redirect: ")).trim();
            return { approved: false, feedback: `User redirect: ${feedback}` };
          }
          return { approved: false };
        },
        onEvent(ev) {
          if (ev.type === "tool_start") {
            console.log(`  [Tool] ${ev.name}(${ev.args})`);
          } else if (ev.type === "tool_end") {
            const preview = (
              ev.output.startsWith("[\n") || ev.output.startsWith("{\n")
                ? ev.output.replace(/\s+/g, " ")
                : ev.output.split("\n")[0]
            ).slice(0, 120);
            console.log(`  [Result] ${preview}`);
          }
        },
      });
      console.log(`\nAgent > ${reply}`);
      messages[0] = await buildSystemPrompt();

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
