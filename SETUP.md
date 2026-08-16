# Environment Setup — Class 2

The canonical install reference for every tool and account used in Class 2. Each lesson's
page links here for the tools it introduces **for the first time** — install a tool when its
lesson arrives, not all upfront.

> **How to use:** find your OS column, run the install command, then run the verify command.
> If verify fails, jump to [Troubleshooting](#troubleshooting).

---

## Shell notes (read first)

- **macOS:** use Terminal (zsh). Commands below assume zsh/bash.
- **Windows:** use **PowerShell**.
  - Chain commands with `;` — **not** `&&` (PowerShell rejects `&&`).
  - Run a built binary as `.\app.exe`, not `./app`.
  - Environment variables are `$env:VAR`, not `$VAR`.
- **After installing anything, open a fresh terminal** so your PATH updates.

Package managers assumed: [Homebrew](https://brew.sh) on macOS, **winget** on Windows
(built into Windows 10/11 as "App Installer"). If you don't have them, every tool also has an
official installer from its own site.

---

## Quick reference

| Tool | First used | macOS (Homebrew) | Windows | Verify |
|---|---|---|---|---|
| Git | assumed | `brew install git` | `winget install --id Git.Git -e` | `git --version` |
| Agentic IDE | Lesson 2.2 | vendor installer (see [Agentic IDE](#agentic-ide)) | vendor installer | agent edits + runs a file |
| Node.js 20+ (npm) | Lesson 2.2 | `brew install node` | `winget install OpenJS.NodeJS.LTS` | `node -v` · `npm -v` |
| Go 1.22+ | Lesson 2.8 | `brew install go` | `winget install GoLang.Go` | `go version` |
| buf | Lesson 2.8 | `brew install bufbuild/buf/buf` | `npm i -g @bufbuild/buf` | `buf --version` |
| gcloud CLI | Lesson 2.2 | `brew install --cask google-cloud-sdk` | `winget install Google.CloudSDK` | `gcloud --version` |
| flyctl | Lesson 2.8 | `brew install flyctl` | `iwr https://fly.io/install.ps1 -UseBasicParsing \| iex` | `fly version` |
| wrangler *(optional)* | Lesson 2.3 | `npm i -g wrangler` | `npm i -g wrangler` | `wrangler --version` |
| firebase-tools *(optional)* | Lesson 2.7 | `npm i -g firebase-tools` | `npm i -g firebase-tools` | `firebase --version` |

---

## Node.js

*First used: Lesson 2.2 — runs the site and app tooling (marketing site from 2.4, Lit app from 2.6).*

- Install from the table above. `node -v` must print **v20 or higher**.
- npm ships with Node; no separate install.

## Go

*First used: Lesson 2.8 — compiles the backend to a single static binary.*

- Install from the table above; verify with `go version` (need 1.22+).
- macOS gotcha: make sure Go's bin dir is on your PATH — add
  `export PATH="$PATH:$(go env GOPATH)/bin"` to `~/.zshrc`, then reopen Terminal.
- Windows: the installer sets PATH automatically; just open a fresh terminal.

## buf

*First used: Lesson 2.8 — generates the Go server interface and the frontend's TypeScript
client from the `.proto` contract.*

- macOS: `brew install bufbuild/buf/buf`.
- Windows: the simplest route is via npm (Node is already installed): `npm i -g @bufbuild/buf`.
- Verify: `buf --version`.

## gcloud

*First used: Lesson 2.8 — deploys the Go backend to Cloud Run.*

- Install from the table above; verify with `gcloud --version`.
- Then sign in and point at your project:
  ```
  gcloud auth login
  gcloud config set project YOUR_PROJECT_ID
  ```

## flyctl

*First used: Lesson 2.8 — the fly.io variant, used later for long-running voice workloads.*

- Install from the table above; verify with `fly version`.
- Then sign in: `fly auth login`.

## Agentic IDE

*First used: Lesson 2.2 — the coding platform for the whole course; the MCP servers from
Lesson 2.2 onward are wired into it.*

- This course assumes an **agentic IDE, not a raw API key**: harness quality — codebase
  indexing, caching, context management, agentic-loop quality — decides how much of your
  codebase the model actually sees. A strong model in a weak harness still underdelivers.
- Choose by criteria, not brand habit: capability, agency, predictability, security, privacy,
  provenance and compliance, maintainability. Class 4 unpacks the full checklist (Lesson 4.3
  covers provenance/compliance).
- **Current shortlist (2026-08):** GitHub Copilot, Cursor, Windsurf, Qoder, Antigravity, Kiro — each has
  places where it wins. This list is the canonical one for the course and gets updated as
  vendors move; the video records the picks close to usage.
- Install from the vendor's site (both macOS and Windows). Verify: open a project and let the
  agent edit and run a file end to end.

## MCP servers

*First used: Lesson 2.2 — the agent's path to your infrastructure. Firebase MCP joins in
Lesson 2.7.*

- Add each server in the IDE's MCP settings panel (the Lesson 2.2 video shows every click);
  exact entries per OS are recorded there and updated here if panels shift.
- **GCP** — pointed at the Lesson 2.2 project · **GitHub** — your account · **Cloudflare** —
  your account.
- Verify: each server answers a list request (the GCP project, your repos).

## Accounts checklist

Cloud accounts and projects are set up in the browser (no local install). Create each one
when its lesson arrives:

| Account / project | First used | What to do |
|---|---|---|
| Domain | Lesson 2.2 | Register at a registrar — multi-year, auto-renew OFF (shown in the video) |
| Cloudflare account | Lesson 2.2 | Sign up on the free plan; domain + Workers configured in Lesson 2.3 |
| GCP project | Lesson 2.2 | Create the project (no billing yet); enable Cloud Run + attach billing in Lesson 2.8 |
| MCP servers (GCP, GitHub, Cloudflare) | Lesson 2.2 | Add + test each in the IDE (shown in the video; Firebase MCP joins in Lesson 2.7) |
| Firebase project | Lesson 2.7 | Created by the agent over Firebase MCP at console.firebase.google.com (no sample data) |
| Firestore database | Lesson 2.8 | Enable Firestore in that project (production mode = default deny) |
| GCP service account | Lesson 2.8 | Create a key for the backend → local `.env`, git-ignored |
| fly.io account | Lesson 2.8 | Create an app (used for later voice workloads) |
| GitHub repo + secrets | Lesson 2.3 | Create the `lectory` monorepo; add `CLOUDFLARE_ACCOUNT_ID` + `CLOUDFLARE_API_TOKEN` as encrypted Actions secrets (`GCP_SA_KEY` joins in Lesson 2.8) |

> **Secrets rule:** the Firebase *web* config is public-by-design (safe in the frontend).
> Service-account keys and deploy tokens are **server-side / GitHub-encrypted secrets —
> never committed to the repo.**

---

## Troubleshooting

- **Windows: "cannot be loaded because running scripts is disabled"** — PowerShell execution
  policy. Run `Set-ExecutionPolicy -ExecutionPolicy RemoteSigned -Scope CurrentUser`.
- **"command not found" right after installing** — open a fresh terminal. On Windows, confirm
  the installer added itself to PATH (or add it manually and reopen).
- **macOS: `brew` not found** — install Homebrew first from brew.sh.
- **`go` not found on macOS** — add the PATH line from the [Go](#go) section to `~/.zshrc`.
- **Running a built binary** — macOS: `./app` · Windows: `.\app.exe`.
