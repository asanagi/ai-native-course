# DocAssistant — Micro Class 2 · Lesson 2.2 Sample

Self-contained Email & Password Authentication inside a single Cloudflare Worker using:
- `migrations/0001_auth.sql` (`users` & `sessions` tables + indexes)
- `worker/src/auth/password.ts` (Web Crypto `PBKDF2-SHA256`, `100_000` rounds, 16-byte random salt)
- `worker/src/auth/cookies.ts` (HMAC-SHA256 signed `HttpOnly` cookies)
- `worker/src/auth/session.ts` (7-day D1 session create/lookup/delete)
- `worker/src/auth/routes.ts` (`GET /auth/login`, `POST /auth/register`, `POST /auth/login`, `POST /auth/logout`)
- `worker/src/index.ts` (`/auth/*`, `/api/me`, and `/app/*` 302 redirect guard)
- `app/src/app-shell.ts` (`/api/me` signed-in profile + Sign Out)

## Verify Locally

```bash
node -e "console.log('SESSION_SECRET=' + require('node:crypto').randomBytes(32).toString('hex'))" > .dev.vars
npx wrangler d1 migrations apply doc-assistant-db --local
npm run build
npx wrangler dev
```
