# Environment Setup — AI-Native Software Engineering

The canonical install reference for every tool and account used across the course. Each lesson page links here for the tools it introduces **for the first time** — install a tool when its lesson arrives, not all upfront.

> **How to use:** find your OS column, run the install command, then run the verify command.

---

## Shell notes (read first)

- **macOS:** use Terminal (zsh). Commands below assume zsh/bash.
- **Windows:** use **PowerShell**.
  - Chain commands with `;` — **not** `&&` (PowerShell rejects `&&`).
  - Run a built binary as `.\app.exe`, not `./app`.
  - Environment variables are `$env:VAR`, not `$VAR`.
- **After installing anything, open a fresh terminal** so your PATH updates.

---

## Quick reference

| Tool | First used | macOS (Homebrew) | Windows | Verify |
|---|---|---|---|---|
| Git | Class 2 | `brew install git` | `winget install --id Git.Git -e` | `git --version` |
| Node.js 20+ (npm) | Class 2 | `brew install node` | `winget install OpenJS.NodeJS.LTS` | `node -v` · `npm -v` |
| Go 1.22+ | Lesson 4.4 | `brew install go` | `winget install GoLang.Go` | `go version` |
| buf | Lesson 4.4 | `brew install bufbuild/buf/buf` | `npm i -g @bufbuild/buf` | `buf --version` |
| gcloud CLI | Class 2 | `brew install --cask google-cloud-sdk` | `winget install Google.CloudSDK` | `gcloud --version` |
| wrangler *(optional)* | Lesson 3.1 | `npm i -g wrangler` | `npm i -g wrangler` | `wrangler --version` |
| firebase-tools *(optional)* | Lesson 4.3 | `npm i -g firebase-tools` | `npm i -g firebase-tools` | `firebase --version` |

---

## Node.js

*First used: Class 2 — runs the marketing site and Lit app tooling (Lesson 3.4 & Lesson 4.1).*

- Install from the table above. `node -v` must print **v20 or higher**.
- npm ships with Node; no separate install needed.

## Go

*First used: Lesson 4.4 — compiles the backend service into a single high-performance static binary.*

- Install from the table above; verify with `go version` (1.22+ required).
- macOS gotcha: make sure Go's bin dir is on your PATH — add `export PATH="$PATH:$(go env GOPATH)/bin"` to `~/.zshrc`.

## buf

*First used: Lesson 4.4 — generates the Go server interface and TypeScript client from Protobuf contracts.*

- macOS: `brew install bufbuild/buf/buf`.
- Windows: `npm i -g @bufbuild/buf`.
- Verify: `buf --version`.

## gcloud

*First used: Class 2 & Lesson 4.4 — authenticates local credentials for MCP tools and deploys Go backend to Cloud Run.*

- Install from the table above; sign in:
  ```bash
  gcloud auth login
  gcloud auth application-default login
  gcloud config set project YOUR_PROJECT_ID
  ```
