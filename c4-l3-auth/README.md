# Lesson 4.3 — Authentication with Firebase via IDE MCP

The authenticated application shell with Firebase Auth UI modal, auth state listeners, and route protection guards.

## Run it locally

```bash
npm install
npm run dev
```

## What's included

- **Firebase Web Config:** `src/firebase.ts` initialized via IDE MCP server
- **Auth Modal Component:** `src/auth-modal.ts` (Email/Password, Magic Link, and error handling)
- **State Listeners:** `src/user-menu.ts` updating profile avatar, name, and sign-out action reactively
- **Route Guarding:** `src/app-shell.ts` guarding private workspace views and checking user session state
