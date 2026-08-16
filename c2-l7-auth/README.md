# Lesson 2.7 — Wire Up Login (Firebase Auth over MCP)

The Lesson 2.6 app with Firebase Auth login wired — the profile header gets a user.

> **Re-authoring note:** renamed from `c2-l4-auth` (pre-2026-08-09 layout), renamed again to
> `c2-l7-auth` on 2026-08-14; the auth wiring is re-authored on the Lesson 2.6 app shell when
> this lesson is recorded. Console configuration is driven by the agent over the Firebase MCP
> server, verified by hand.

## Run it (after recording)

```bash
npm install
npm run dev
```

## What will be here

- Sign-in component + auth-state listener driving the profile header
- One identity across surfaces — marketing site and app headers agree
- Protected route with the direct-access check; code login noted, MFA when earned

## Console setup (Segment 3, over MCP)

Firebase MCP → create project (no sample data) → register web app → fetch config →
enable Authentication → add the email/password provider → note authorized domains.

## Secrets

The Firebase **web** config is public-by-design (safe in the frontend). No Admin SDK key yet —
the backend that needs one arrives in Lesson 2.8.
