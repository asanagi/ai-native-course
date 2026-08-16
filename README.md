# Course Sample Code — AI-Native Software Engineering

Companion code for the **"AI-Native Software Engineering"** classroom. Each Class 2 lesson builds on the last; the folders below hold the app's state at each lesson, so you can start from any point or compare states.

## How to use

```bash
git clone <public-repo-url> course-samples

# once a lesson's code has landed in its folder, cd in and run it, e.g.:
cd course-samples/c2-l6-app
npm install
npm run dev
```

> **Publishing note (author-facing):** the repo publishes the per-lesson folders exactly as
> authored here — clone once, cd into the lesson's folder, run. No git tags or checkouts in the
> student workflow (the earlier tag idea is dropped: folders are simpler for beginners and let
> learners compare two lesson states side by side). To make this folder its own repo: `git init`
> here, commit, then add the public remote.

## Lesson map

| Folder | Lesson | What's here | Key commands |
| --- | --- | --- | --- |
| `c2-l5-site/` | 2.5 Marketing site | `requirements.md`, `design.md`, generated static pages | `npm run build`, `npm run preview` |
| `c2-l6-app/` | 2.6 Bare-bone app | Lit + PWA shell, unwired profile header | `npm create vite`, `npm run dev`, `npm run build` |
| `c2-l7-auth/` | 2.7 Wire up login | Firebase Auth wiring (configured over MCP) | `npm install`, `npm run dev` |
| `c2-l8-backend/` | 2.8 UserService + deploy | Go service, Connect RPC `GetProfile`, token middleware, deploy configs | `go run .`, `go build`, `buf generate` |
| `templates/` | (shared) | Reusable starters: security rules, workflow, fly.toml | — |

> **Re-authoring note (2026-08-14):** folders were renamed to the 8-lesson Class 2 spine;
> the legacy pre-restructure code was removed on 2026-08-12. Each folder is refilled with
> its lesson's end state as that lesson is recorded (see each folder's README). Lessons 2.2
> (setup) and 2.3 (Cloudflare & deployment environment) ship no runnable code of their own —
> Lesson 2.4's artifacts (`requirements.md`, `design.md`, page mocks) travel in `c2-l5-site/`.

## Prerequisites

> **Installing anything?** See [SETUP.md](SETUP.md) — the canonical Mac/Windows install guide for every tool and account below, with verify commands and troubleshooting.

- Node.js 20+ (LTS) and npm
- Go 1.22+ and `buf` (Lesson 2.8)
- A domain, Cloudflare + GCP accounts, and MCPs wired (Lesson 2.2); domain + Workers configured in Lesson 2.3
- A Firebase project (Lesson 2.7); Firestore enabled in it (Lesson 2.8)
- `gcloud` CLI (Lesson 2.8); `flyctl` for later voice workloads

## Secrets — never commit these

- The Firebase **web** config is public-by-design and safe in the frontend.
- Firebase **Admin SDK service-account keys** are server-side only → local `.env`, git-ignored.
- Deploy credentials (Cloudflare API token, GCP service-account key) → GitHub encrypted secrets, never in the repo.
