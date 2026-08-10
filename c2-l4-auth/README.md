# Lesson 2.4 — Authentication (Firebase Auth)

Sign-in without hand-rolling security-critical code. Builds on the 2.2 frontend and 2.3 backend.

## Run it

```bash
# frontend
npm install firebase
npm run dev

# backend (verifies Firebase ID tokens via the Admin SDK)
go run .
```

## What's here

- Frontend: Firebase JS SDK, a sign-in component, auth-state-driven UI
- Backend: token-verification middleware (Firebase Admin SDK); verified identity in the handler

## Console setup (Segment 3)

Firebase console → create project (no sample data) → register web app → copy config →
enable Authentication → add the email/password provider → note authorized domains.

## Secrets

- The Firebase **web** config is public-by-design (safe in the frontend).
- The **Admin SDK service-account key** is server-side only → local `.env`, never committed.
