# Workspace Rules — Local AI Project

## Project Overview
- Lightweight Node.js 22+ ESM project using native `fetch` and built-in Node APIs.

## Coding Standards
- Use ES Modules (`import` / `export`) and modern Node.js built-ins.
- Keep edits focused and under 150 lines per change.
- Never commit `.env` files, API keys, or local scratch outputs.

## Verification
- Run `git status` (to confirm `.env` stays ignored) and verify env loading with `node --env-file=.env -e "console.log(Boolean(process.env.LLM_API_KEY), process.env.LLM_MODEL)"`.
