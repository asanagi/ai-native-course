# Agent Class 3 · Lesson 3.4 — Live Web Fetching (`fetch_url`) & Citation Grounding

Extends `agent-c3-l3` with live web page fetching (`src/web_fetch.js`) featuring timeout guards (`AbortSignal.timeout`), HTML clutter stripping, local/metadata host blocking, and strict inline `[Source: file_or_url]` citation grounding in `src/context.js`.

```bash
cp .env.example .env
# Add your LLM_API_KEY in .env
npm run index-docs
npm run cli
```
