// src/compaction.js
import { callLLM } from "./llm.js";

export const SUMMARY_PREFIX = "[Conversation Summary]:\n";

export function isSummaryMessage(msg) {
  return msg?.role === "system" && typeof msg.content === "string" && msg.content.startsWith(SUMMARY_PREFIX);
}

export async function compactMessages(messages, { maxMessages = 6, keepRecent = 2 } = {}) {
  if (messages.length <= maxMessages + 1) return messages;

  const systemMsg = messages[0];
  let splitIdx = Math.max(1, messages.length - keepRecent);

  // Never split mid-turn: walk back to a user message so tool_calls & tool outputs stay intact
  while (splitIdx > 1 && messages[splitIdx]?.role !== "user") {
    splitIdx--;
  }

  if (splitIdx <= 1) return messages;

  const olderMessages = messages.slice(1, splitIdx);
  const recentMessages = messages.slice(splitIdx);

  const transcript = olderMessages
    .map((m) => {
      if (m.tool_calls?.length) {
        const names = m.tool_calls.map((c) => c.function.name).join(", ");
        return `ASSISTANT [tool_calls]: ${names}`;
      }
      return `${m.role.toUpperCase()}: ${m.content || ""}`;
    })
    .join("\n");

  const summaryReply = await callLLM([
    {
      role: "system",
      content:
        "Compress the conversation transcript below into concise bullet points. Preserve all user facts, project names, ports, file paths, decisions, and tool findings. Merge any prior summary cleanly.",
    },
    { role: "user", content: transcript },
  ]);

  const summaryMsg = {
    role: "system",
    content: `${SUMMARY_PREFIX}${(summaryReply.content || "").trim()}`,
  };

  return [systemMsg, summaryMsg, ...recentMessages];
}
