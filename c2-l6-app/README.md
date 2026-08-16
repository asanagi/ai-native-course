# Lesson 2.6 — Bare-Bone App (Lit + PWA)

The app shell the rest of the course runs on: Lit + PWA with an unwired profile header.

> **Re-authoring note:** renamed from `c2-l2-frontend` (pre-2026-08-09 layout), renamed again
> to `c2-l6-app` on 2026-08-14 for the 8-lesson spine; the legacy scaffold code was removed
> on 2026-08-12. The `profile-header` app shell is re-authored here when this lesson is
> recorded; segments below follow the new script.

## Run it (after recording)

```bash
npm install
npm run dev      # dev server with hot reload
npm run build    # production build — note the small output
```

## What will be here

- Lit components as native web elements (Shadow DOM-scoped styles)
- The unwired profile header — UI before auth; Lesson 2.7 lights it up
- Vite dev server (hot reload) and a production build to `dist/`
- Web app manifest + service worker → installable PWA

## Maps to video segments

- Segment 3 — scaffold & first run
- Segment 4 — profile header component, hot reload, Shadow DOM scoping, devtools
- Segment 5 — manifest, service worker, install prompt, production build

> Starting from scratch? `npm create vite@latest -- --template lit-ts`.
