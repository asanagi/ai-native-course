# Course Sample Code — AI-Native Software Engineering

Companion code for the **"AI-Native Software Engineering"** classroom. The folders below hold reference snapshots and starter templates for each milestone lesson across Class 3, Class 4, and Class 5.

## How to use

```bash
git clone <public-repo-url> course-samples

# cd into any lesson folder to inspect or run, e.g.:
cd course-samples/c4-l1-app
npm install
npm run dev
```

## Lesson Map

| Folder | Lesson | What's here | Key commands |
| --- | --- | --- | --- |
| `local-dev-setup/` | **Local AI Dev Setup · Lesson 3** · API Keys & `.env` Hygiene | `.env.example`, `.gitignore`, starter `AGENTS.md` | `git init`, `git status` |
| `micro-saas-setup/` | **Micro SaaS Setup · Lessons 1–4** · Cloudflare Single-Worker Baseline | `gitignore`, Micro SaaS `AGENTS.md`, `README.md`, `package.json`, `tsconfig.json`, `wrangler.jsonc`, `worker/src/index.ts`, `mcp_config.example.json` | `npm run typecheck`, `npx wrangler dev` |
| `micro-c2-l4/` | **Micro Class 2 · Lesson 2.4** · Authenticated Workspace CRUD & Worker Smoke Tests | `worker/src/routes/workspaces.ts` & `documents.ts` (session-bound CRUD), `getAuthUser()` guards in `worker/src/index.ts`, live `fetch` CRUD in `app/src/app-shell.ts`, `vitest.config.ts` + `tests/worker.smoke.test.ts` (4 offline tests), `test` inside `build` | `npm install`, `npm run build`, `npx wrangler dev` |
| `c3-l2-specs/` | **Lesson 3.2 & 3.3** · Specifications & Brand Tokens | `product_requirements_draft.md`, `web_requirement_draft.md`, `product_requirements.md`, `web_requirements.md`, `web_design.md` | — |
| `c3-l4-site/` | **Lesson 3.4** · Marketing Site (Generate & Ship) | Static multi-page HTML site, CSS design system, Turnstile bot defense, Cloudflare compliance rules | `npm run build`, `npm run preview` |
| `c4-l1-app/` | **Lesson 4.1 & 4.2** · Lit App Shell & PWA | Lit + TypeScript Web Components, Shadow DOM isolation, unwired `<user-menu>`, PWA `manifest.webmanifest`, `sw.js` | `npm run dev`, `npm run build` |
| `c4-l3-auth/` | **Lesson 4.3** · Firebase Authentication via MCP | Firebase Auth UI modal, auth state listeners, route protection guards | `npm install`, `npm run dev` |
| `c4-l4-backend/` | **Lesson 4.4** · Go UserService & Cloud Run Deploy | Go service, Connect RPC protobuf specs (`user.proto`), Firestore token middleware, Cloud Run CI/CD | `go run .`, `go build`, `buf generate` |
| `c5-l1-unit-tests/` | **Lesson 5.1** · Go Testing & Offline Fakes | Fast offline unit suite, `httptest` loopback server, `fakeAuthInterceptor`, in-memory fake profile store | `go test -v ./...`, `go test -cover` |
| `c5-l2-ai-tests/` | **Lesson 5.2** · AI-Assisted Test Expansion | Adversarial edge test cases, boundary vectors, malformed header checks, statement coverage delta (~80%) | `go test -v ./...`, `go tool cover` |
| `c5-l3-harness/` | **Lesson 5.3** · Integration Harness & Token Minting | Authentic headless auth testing, `mintTestIDToken` (Google Identity Toolkit), two-mode harness switch | `go test -v -tags=integration ./...` |
| `c5-l4-staging/` | **Lesson 5.4** · Staging Parity Specs | Zero-cost Cloud Run staging setup (`user-service-staging`), isolated database config, GitHub environment policies | — |
| `agent-c1-l1/` | **Agent Class 1 · Lesson 1.1** · First LLM Call (`LLM ≠ Agent`) | Zero-dependency Node.js 22+ `fetch` client (`src/llm.js`), `.env.example`, `.gitignore` | `npm start` |
| `agent-c1-l2/` | **Agent Class 1 · Lesson 1.2** · Conversation State & CLI | Reusable `callLLM(messages)` (`src/llm.js`) + `node:readline/promises` loop & anchored `messages[]` (`src/cli.js`) | `npm run cli` |
| `agent-c1-l3/` | **Agent Class 1 · Lesson 1.3** · Tools & Agent Loop | Workspace-confined tools (`list_dir`, `read_file`, `get_local_time` in `src/tools.js`) + `Think → Act → Observe` loop (`src/agent.js`) | `npm run cli` |
| `agent-c1-l4/` | **Agent Class 1 · Lesson 1.4** · Structured Outputs | Dependency-free schema validator (`src/validate.js`) + self-repair loop (`src/structured_agent.js`) | `npm run repo-audit` |
| `agent-c1-l5/` | **Agent Class 1 · Lesson 1.5** · Localhost Studio UI | Zero-dependency HTTP backend (`src/server.js`) + dark glassmorphic browser UI (`public/index.html`) | `npm run web` |
| `agent-c2-l1/` | **Agent Class 2 · Lesson 2.1** · Context Compaction | Sliding-window summarization (`src/compaction.js`), tool-pair boundary protection, `/compact` & `[SUMMARY]` CLI | `npm run cli` |
| `agent-c2-l2/` | **Agent Class 2 · Lesson 2.2** · Persistent File Memory | Human-readable `.agent/memory.json` store (`src/memory.js`), `save_memory` / `recall_memories` tools, `/memories` CLI | `npm run cli` |
| `agent-c2-l3/` | **Agent Class 2 · Lesson 2.3** · Workspace Rules & Dynamic Context | Auto-discovers `AGENTS.md`, runtime metadata & disk memories (`src/context.js`), `/context` CLI inspector | `npm run cli` |
| `agent-c2-l4/` | **Agent Class 2 · Lesson 2.4** · Procedural Memory (`SKILL.md`) | Scans `skills/*/SKILL.md` frontmatter catalog (`src/skills.js`), lazy-loads via `load_skill(name)`, `/skills` CLI | `npm run cli` |
| `agent-c2-l5/` | **Agent Class 2 · Lesson 2.5** · Stateful Web Studio | Multi-session JSON store (`.agent/sessions/` in `src/sessions.js`), updated `src/server.js` & 3-pane Memory/Skills Drawer (`public/index.html`) | `npm run web` |
| `agent-c3-l1/` | **Agent Class 3 · Lesson 3.1** · Lexical Search (`search_files`) | Live recursive workspace keyword search (`search_files` in `src/tools.js`) + `docs/` PulseMetrics runbooks | `npm run cli` |
| `agent-c3-l2/` | **Agent Class 3 · Lesson 3.2** · Chunking & Vector Embeddings | Overlapping text chunking (`src/rag.js`), `embedTexts()` (`src/llm.js`), local indexer (`src/index_docs.js`) writing `.agent/rag_index.json` | `npm run index-docs` |
| `agent-c3-l3/` | **Agent Class 3 · Lesson 3.3** · Cosine Similarity & Hybrid RAG | Pure-JS `cosineSimilarity` + hybrid keyword/vector `searchKnowledge()` (`src/rag.js`), `search_knowledge` tool & `/rag` CLI command | `npm run cli` |
| `agent-c3-l4/` | **Agent Class 3 · Lesson 3.4** · Live Web Fetching & Citations | Safe `fetchWebPage()` (`src/web_fetch.js`) with `AbortSignal.timeout`, HTML stripping, private-host guard, `fetch_url` & `[Source: ...]` grounding | `npm run cli` |
| `agent-c3-l5/` | **Agent Class 3 · Lesson 3.5** · Cited Knowledge Studio | Source snippet extraction (`src/server.js`) + clickable `[Source: ...]` pills & expandable **Retrieved Sources** drawer (`public/index.html`) | `npm run web` |
| `agent-c4-l1/` | **Agent Class 4 · Lesson 4.1** · Write Tools & Parallel Reads | `TOOL_POLICIES`, `write_file`, `patch_file` (`src/tools.js`), parallel `readOnly` dispatch (`src/agent.js`), write guidance (`src/context.js`) | `npm run cli` |
| `agent-c4-l2/` | **Agent Class 4 · Lesson 4.2** · Live SSE Streaming & Cancel | `AbortSignal` (`src/llm.js`, `src/agent.js`), `POST /api/chat/stream` + `/api/chat/cancel` (`src/server.js`), live SSE reader + **Stop** button (`public/index.html`) | `npm run web` |
| `templates/` | (Shared, **Lesson 2.5 & 5.5**) | Reusable starters: AI-native `.gitignore`, `deploy-api-gated.yml` (multi-stage CI/CD), security rules, config templates | — |

## Prerequisites

> **Installing anything?** See [SETUP.md](SETUP.md) — the canonical Mac/Windows install guide for every tool and account used in the course.

- **Node.js 20+ (LTS) & npm** (Site & frontend app tooling)
- **Go 1.22+ & buf** (Lesson 4.4 Go backend & Protobuf contracts)
- **Cloudflare & GCP Accounts** (Class 2 setup; custom domains & Cloudflare Workers in Lesson 3.1)
- **Firebase Project & Firestore** (Lesson 4.3 authentication & Lesson 4.4 database)
- **gcloud CLI** (Lesson 4.4 Cloud Run deployment)

## Secrets & Security — Never Commit These

- Frontend Firebase **web** config is public-by-design and safe in client code.
- Server-side Firebase **Admin SDK service account keys** are server-only $\rightarrow$ store in local `.env`, git-ignored.
- Cloud deployment credentials (`CLOUDFLARE_API_TOKEN`, `GCP_SA_KEY`) live in GitHub Encrypted Secrets, never in git repositories.
