# Lesson 2.8 — UserService + First Deploy

The Go backend that completes the product: a typed Connect RPC API answering `GetProfile`,
Firebase tokens verified, profiles and roles from Firestore — deployed to Cloud Run by CI.

> **Re-authoring note:** renamed from `c2-l3-backend` (pre-2026-08-09 layout), renamed again
> to `c2-l8-backend` on 2026-08-14; the legacy greeting-demo code was removed on 2026-08-12.
> The `GetProfile` service (users collection, token middleware, AI-drafted token test) is
> authored here when this lesson is recorded. Layout, codegen flow, and commands below
> already match the new script.

## Run it (after recording)

```bash
go run .                       # dev server on :8080 (fast startup, no Docker)
curl localhost:8080/health     # -> ok
go build -o app .              # single static binary — the whole deployable artifact
buf generate                   # regenerate Go server + TypeScript client from proto/
```

## What will be here

- Flat layout: `main`, handlers, services — wired by hand in `main.go` (no DI framework)
- One typed Connect RPC method (`UserService.GetProfile`) called from the Lesson 2.7 app via the generated client
- Firebase ID-token verification middleware (Admin SDK) — no valid token, no access
- Profiles + roles read from Firestore via the Admin SDK (the only trusted writer)
- Service contract in `proto/` — the single source of truth; `buf generate` produces the Go server interface (`gen/go`) and the TypeScript client (`gen/ts`)
- CORS enabled so the Cloudflare-hosted frontend can call the API
- `gen/` stays committed so `go run .` works at once; re-run `buf generate` after editing `proto/`

## Maps to video segments

- Segment 4 — scaffold and run (`go mod init`, `go run`, `go build`)
- Segment 5 — the `.proto` contract, `buf generate`, bind the Lit app, evolve the contract safely
- Segment 6 — Firestore + GCP service account; profile read via the Admin SDK
- Segment 7 — token verification + the AI-drafted token test script; CORS in DevTools
- Segment 8 — first backend deploy with CI (workflow from `../templates/deploy-api.yml`)

## Secrets

- The Admin SDK service-account key is server-side only → local `.env`, git-ignored, never committed.
- Deploy credentials (`GCP_SA_KEY`, `CLOUDFLARE_API_TOKEN`) live in GitHub encrypted secrets.
