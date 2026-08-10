# Course Sample Code — AI-Native Software Engineering

Companion code for the **"AI-Native Software Engineering"** classroom. Each Class 2 lesson builds on the last; the folders below hold the app's state at each lesson, so you can start from any point or compare states.

## How to use

```bash
git clone <public-repo-url> course-samples

# then for each lesson, cd into its folder and run the key commands:
cd course-samples/c2-l2-frontend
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
| `c2-l2-frontend/` | 2.2 Frontend scaffolding | Lit + PWA app shell | `npm create vite`, `npm run dev`, `npm run build` |
| `c2-l3-backend/` | 2.3 Go backend | Go service, Connect RPC | `go run .`, `go build` |
| `c2-l4-auth/` | 2.4 Authentication | Firebase Auth in frontend + Go token middleware | `npm install firebase`, `go run .` |
| `c2-l5-data/` | 2.5 Firestore | API-only data access via Admin SDK | `go run .` |
| `c2-l6-deploy/` | 2.6 Deployment pipeline | `.github/workflows/`, deploy configs | `git push` |
| `templates/` | (shared) | Reusable starters: security rules, workflow, fly.toml | — |

## Prerequisites

> **Installing anything?** See [SETUP.md](SETUP.md) — the canonical Mac/Windows install guide for every tool and account below, with verify commands and troubleshooting.

- Node.js 20+ (LTS) and npm
- Go 1.22+
- A Firebase project (Lessons 2.4+)
- Cloudflare, GCP (Cloud Run), and fly.io accounts (Lesson 2.6)
- `gcloud` and `flyctl` CLIs (Lesson 2.6)

## Secrets — never commit these

- The Firebase **web** config is public-by-design and safe in the frontend.
- Firebase **Admin SDK service-account keys** are server-side only → local `.env`, git-ignored.
- Deploy credentials (Cloudflare API token, GCP service-account key) → GitHub encrypted secrets, never in the repo.
