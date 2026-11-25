# Agent Class 2 · Lesson 2.3 — Workspace Rules (`AGENTS.md`) & Dynamic System Prompts

Reference sample code for **Building Agentic AI — Lesson 2.3: Workspace Rules (`AGENTS.md`) & Dynamic System Prompts**.

## What Was Added

- `AGENTS.md` — Concise repository conventions and coding constraints checked into the workspace root.
- `src/context.js` — Zero-dependency dynamic context assembler (`loadWorkspaceRules`, `getRuntimeContext`, `formatSavedMemories`, `buildSystemPrompt`) with a 4,000-char token guard on `AGENTS.md`.
- `src/cli.js` — Replaces the static `SYSTEM_PROMPT` constant with `await buildSystemPrompt()` at startup, `/clear`, and after turns, and adds `/context` to inspect the live assembled system prompt.

## Quickstart

Requires **Node.js 22+** (uses native `fetch` and built-in `--env-file=.env` with zero npm dependencies).

```bash
cp .env.example .env
# Edit .env with your Gemini / OpenAI API key (or Ollama local endpoint)

npm run cli
```

Run `/context` at startup to inspect the runtime metadata, `AGENTS.md` rules, and saved `.agent/memory.json` facts assembled directly into `messages[0]`. Ask about workspace rules or saved facts to confirm the model knows them immediately without extra tool calls.
