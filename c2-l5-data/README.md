# Lesson 2.5 — App Data with Firestore

API-only data access: the frontend never holds a Firestore SDK; the Go backend owns all data.

## Run it

```bash
go run .    # backend writes to Firestore via the Admin SDK and serves the typed API
```

## What's here

- Frontend calls a Connect RPC method (no Firestore SDK in the browser)
- Backend validates, writes via the Admin SDK, returns a typed result
- Async updates noted over the backend's SSE/WebSocket channel

## Console setup (Segment 5)

Firestore console → create database in **production mode** (default deny) → create a
collection + sample document → write owner-scoped security rules
(starter: [`../templates/firestore.rules`](../templates/firestore.rules)).

## Secrets

The Admin SDK service-account key is server-side only — never committed.
