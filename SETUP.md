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
| Node.js 20+ (npm) | Lesson 2.2 | `brew install node` | `winget install OpenJS.NodeJS.LTS` | `node -v` · `npm -v` |
| Go 1.22+ | Lesson 2.3 | `brew install go` | `winget install GoLang.Go` | `go version` |
| buf | Lesson 2.3 | `brew install bufbuild/buf/buf` | `npm i -g @bufbuild/buf` | `buf --version` |
| gcloud CLI | Lesson 2.6 | `brew install --cask google-cloud-sdk` | `winget install Google.CloudSDK` | `gcloud --version` |
| flyctl | Lesson 2.6 | `brew install flyctl` | `iwr https://fly.io/install.ps1 -UseBasicParsing \| iex` | `fly version` |
| wrangler *(optional)* | Lesson 2.6 | `npm i -g wrangler` | `npm i -g wrangler` | `wrangler --version` |
| firebase-tools *(optional)* | Lesson 2.5 | `npm i -g firebase-tools` | `npm i -g firebase-tools` | `firebase --version` |

---

## Node.js

*First used: Lesson 2.2 — runs the Lit dev server and production build.*

- Install from the table above. `node -v` must print **v20 or higher**.
- npm ships with Node; no separate install.

## Go

*First used: Lesson 2.3 — compiles the backend to a single static binary.*

- Install from the table above; verify with `go version` (need 1.22+).
- macOS gotcha: make sure Go's bin dir is on your PATH — add
  `export PATH="$PATH:$(go env GOPATH)/bin"` to `~/.zshrc`, then reopen Terminal.
- Windows: the installer sets PATH automatically; just open a fresh terminal.

## buf

*First used: Lesson 2.3 — generates the Go server interface and the frontend's TypeScript
client from the `.proto` contract.*

- macOS: `brew install bufbuild/buf/buf`.
- Windows: the simplest route is via npm (Node is already installed): `npm i -g @bufbuild/buf`.
- Verify: `buf --version`.

## gcloud

*First used: Lesson 2.6 — deploys the Go backend to Cloud Run.*

- Install from the table above; verify with `gcloud --version`.
- Then sign in and point at your project:
  ```
  gcloud auth login
  gcloud config set project YOUR_PROJECT_ID
  ```

## flyctl

*First used: Lesson 2.6 — the fly.io variant, used later for long-running voice workloads.*

- Install from the table above; verify with `fly version`.
- Then sign in: `fly auth login`.

## Accounts checklist

Cloud accounts and projects are set up in the browser (no local install). Create each one
when its lesson arrives:

| Account / project | First used | What to do |
|---|---|---|
| Firebase project | Lesson 2.4 | Create at console.firebase.google.com (no sample data) |
| Firestore database | Lesson 2.5 | Enable Firestore in that project (production mode = default deny) |
| Cloudflare account | Lesson 2.6 | Create a Pages project and an API token |
| GCP project + Cloud Run | Lesson 2.6 | Enable Cloud Run; create a service-account key |
| fly.io account | Lesson 2.6 | Create an app (used for later voice workloads) |
| GitHub repo + secrets | Lesson 2.6 | Add `CLOUDFLARE_API_TOKEN` and `GCP_SA_KEY` as encrypted Actions secrets |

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
