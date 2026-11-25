# Agent Class 2 · Lesson 2.5 — Stateful Web Studio: Persistent Sessions & Memory Drawer

Reference sample code for **Building Agentic AI — Lesson 2.5: Stateful Web Studio: Persistent Sessions & Memory Drawer**.

## What Was Added

- `src/sessions.js` — JSON session persistence in `.agent/sessions/<id>.json` (`createSession`, `loadSession`, `saveSession`, `listSessions`, `sanitizeSessionId`), refreshing `messages[0]` with `buildSystemPrompt()` on every reload.
- `src/server.js` — Multi-session HTTP API (`GET /api/sessions`, `POST /api/sessions`, `GET /api/sessions/:id`, `GET /api/state`, `POST /api/chat`, `POST /api/reset`) connecting session persistence, compaction, disk memories, and skill tracking.
- `public/index.html` — Three-pane **Stateful Agent Studio** UI featuring a left **Sessions** switcher (`+ New` + history counts), center **Chat & Tool Cards**, and right **Memory & Skills Drawer** highlighting `.agent/memory.json` facts and `LOADED` skills in real time.

## Quickstart

Requires **Node.js 22+** (uses native `fetch` and built-in `--env-file=.env` with zero npm dependencies).

```bash
cp .env.example .env
# Edit .env with your Gemini / OpenAI API key (or Ollama local endpoint)

npm run web
```

Open `http://127.0.0.1:3000/`, save a durable fact, run a security audit (`load_skill` lights up in the Skills Drawer), create a second session, switch back, and reload the browser (`F5`) to confirm the `?session=<id>` URL restores your compacted summary (since `compactMessages()` defaults to `maxMessages = 6` once Turn 2 runs), recent tool cards, saved memories, and `LOADED` skill badges cleanly from `.agent/`.
