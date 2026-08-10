# Lesson 2.2 — Frontend Scaffolding (Lit + PWA)

The app shell the rest of the course runs on.

## Run it

```bash
npm install
npm run dev      # dev server with hot reload
npm run build    # production build — note the small output
```

## What's here

- Lit components as native web elements (Shadow DOM-scoped styles)
- Vite dev server (hot reload) and a production build to `dist/`
- Web app manifest + service worker → installable PWA

## Maps to video segments

- Segment 3 — scaffold & first run
- Segment 4 — first component, hot reload, style scoping, devtools
- Segment 5 — manifest, service worker, install prompt, production build

> Starting from scratch? `npm create vite@latest -- --template lit-ts`.
