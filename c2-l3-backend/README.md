# Lesson 2.3 — The Go Backend Service

A small, production-shaped Go service exposing a typed Connect RPC API.

## Run it

```bash
go run .                       # dev server on :8080 (fast startup, no Docker)
curl localhost:8080/health     # -> ok

# Call the typed endpoint (Connect protocol, JSON codec):
curl -X POST localhost:8080/app.v1.GreetService/SayHello -H "Content-Type: application/json" -d '{"name":"AI-native"}'
# -> {"message":"Hello, AI-native — from the Go backend!"}

go build -o app .              # single static binary — the whole deployable artifact
buf generate                   # regenerate Go server + TypeScript client from proto/
```

## What's here

- Flat layout: `main`, handlers, services — wired by hand in `main.go` (no DI framework)
- One typed Connect RPC endpoint (`GreetService.SayHello`), called from the Lesson 2.2 frontend
- Service contract in `proto/` — the single source of truth; `buf generate` produces the Go server interface (`gen/go`) and the TypeScript client (`gen/ts`)
- CORS enabled so the Lit dev server (a different origin) can call the API
- `gen/` is committed so `go run .` works at once; re-run `buf generate` after editing `proto/`

## Maps to video segments

- Segment 7 — scaffold and run (`go mod init`, `go run`, `go build`)
- Segment 8 — structure the service, add a typed endpoint, call it from Lit
- Segment 9 — the generated interface: `buf generate`, bind the Lit frontend, evolve the contract safely
