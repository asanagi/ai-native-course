# Lesson 4.4 — Type-Safe Go Backend, Connect RPC & Cloud Run Deploy

The high-performance Go backend service: typed Connect RPC contracts, Firebase ID-token verification middleware, Firestore database layer, and automated Cloud Run CI/CD.

## Run it locally

```bash
cd services/user
go run .                       # dev server on :8082 (sub-millisecond startup)
curl localhost:8082/health     # -> ok
go build -o app .              # single static binary deployable artifact

# From c4-l4-backend root:
buf generate                   # regenerate Go handlers & TypeScript client from proto/
```

## What's included

- **Protobuf Contracts:** `proto/app/v1/user.proto` generating typed Go server interfaces and TypeScript clients
- **Go UserService:** Minimal `main.go` with strict CORS configuration and health check endpoints
- **Firebase Token Middleware:** Verifying Firebase JWT bearer tokens with Firebase Admin SDK
- **Firestore Data Layer:** Reading and writing user profiles, roles, and tenant metadata
- **Automated CI/CD:** `.github/workflows/deploy-api.yml` deploying the Go microservice to Google Cloud Run via `services/user/Dockerfile` (Cloud Build `source: .` with `--dockerfile`)
