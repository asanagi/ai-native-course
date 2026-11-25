# Agent Class 2 · Lesson 2.1 — Context Compaction & Sliding-Window Summarization

Reference sample code for **Building Agentic AI — Lesson 2.1: Context Compaction & Sliding-Window Summarization**.

## What Was Added

- `src/compaction.js` — Sliding-window LLM summarization (`compactMessages`) with `[Conversation Summary]:` tagging (`isSummaryMessage`) and a backward boundary guard so `assistant` `tool_calls` are never split from their `role: "tool"` outputs.
- `src/cli.js` — Automatic compaction after turns exceed `maxMessages = 6`, manual `/compact` trigger, and `/history` displaying `[SUMMARY]` badges.

## Quickstart

Requires **Node.js 22+** (uses native `fetch` and built-in `--env-file=.env` with zero npm dependencies).

```bash
cp .env.example .env
# Edit .env with your Gemini / OpenAI API key (or Ollama local endpoint)

npm run cli
```

Try sharing a few project constraints in Turn 1, running a multi-tool question in Turn 2 (e.g., *"List files in src and read package.json"*), then typing `/history` to see `[1] system [SUMMARY]` and asking about your Turn 1 facts.
