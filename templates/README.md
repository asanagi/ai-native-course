# Reusable Templates

Starting points referenced by the lessons. Copy into your project and adapt — the lessons build each one up and explain every part.

| File | Used in | Purpose |
| --- | --- | --- |
| `firestore.rules` | Lesson 4.4 | Default-deny + defense-in-depth rules (the Admin SDK backend is the only trusted writer) |
| `deploy-web.yml` | Lesson 3.4 | GitHub Actions: build the marketing site → deploy to its Cloudflare Worker |
| `deploy-app.yml` | Lesson 4.2 | GitHub Actions: build the app shell → deploy to its Cloudflare Worker |
| `deploy-api.yml` | Lesson 4.4 | GitHub Actions: auth → deploy to Cloud Run via Cloud Build (`source: .` with `--dockerfile=services/user/Dockerfile`) |
| `deploy-api-gated.yml` | Lesson 5.5 | GitHub Actions: 5-stage gated pipeline (lint → offline unit tests → deploy staging → integration tests → guarded prod promotion) |
| `Dockerfile` | Lesson 4.4 | Multi-stage build placed at `services/user/Dockerfile` that Cloud Build containerizes with root context via `source: .` |
| `fly.toml` | Lesson 4.4 | fly.io app config for long-running / stateful workloads (voice, later in the course) |
| `wrangler-web.toml` | Lesson 3.4 | Cloudflare Worker config for static marketing site (`web/wrangler.toml`) |
| `wrangler-app.toml` | Lesson 4.2 | Cloudflare Worker config for SPA Web App (`app/wrangler.toml`) |
| `gitignore` | Lesson 2.5 | Comprehensive AI-native `.gitignore` template (agent scratch, IDE session state, secrets, token bloat) |
| `AGENTS.md` | Lesson 2.3 & 2.5 | Master AI agent steering handbook (product vision, lean stack invariants, blacklist, surgical diffs, quality gates) |

