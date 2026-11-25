# Agent Class 2 · Lesson 2.2 — Persistent Cross-Session Memory on Disk

Reference sample code for **Building Agentic AI — Lesson 2.2: Persistent Cross-Session Memory on Disk**.

## What Was Added

- `src/memory.js` — Zero-dependency human-readable JSON store (`readMemories`, `saveMemory`, `recallMemories`) reading and writing `.agent/memory.json` via `node:fs/promises`.
- `src/tools.js` — Added `save_memory` and `recall_memories` tool schemas and handlers.
- `src/cli.js` — Displays stored memory count on startup, adds `/memories` command to inspect `.agent/memory.json` directly, and instructs the assistant to save and recall durable project facts across restarts.

## Quickstart

Requires **Node.js 22+** (uses native `fetch` and built-in `--env-file=.env` with zero npm dependencies).

```bash
cp .env.example .env
# Edit .env with your Gemini / OpenAI API key (or Ollama local endpoint)

npm run cli
```

Try telling the agent a few lasting project facts in Session 1 (e.g., *"Remember across sessions: PulseMetrics uses PostgreSQL 16, Vitest for tests, and TypeScript strict mode."*), check `.agent/memory.json`, `/exit`, restart `npm run cli`, and ask *"What database and test runner does our project use?"*.
