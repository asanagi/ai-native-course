# Lesson 4.1 & 4.2 — App Shell with Lit, Web Components & PWA

The lightweight frontend application shell: native Lit Web Components, Shadow DOM style encapsulation, unwired user menu, and offline PWA service worker.

## Run it locally

```bash
npm install
npm run dev      # Vite dev server with instant hot reload (http://localhost:8081)
npm run build    # compact production bundle to dist/
```

## What's included

- **Lit Web Components:** Native custom elements with zero virtual DOM or synthetic event wrapper overhead
- **Shadow DOM Style Scoping:** Encapsulated CSS in `src/user-menu.ts` and `src/app-header.ts` — zero leaking styles
- **PWA Manifest & Service Worker:** `public/manifest.webmanifest` and `public/sw.js` for 0ms Cache-First offline boot & desktop install
- **Edge Deployment Configuration:** `app/wrangler.toml` and `.github/workflows/deploy-app.yml` targeting Cloudflare Workers at `https://app.lectory.dev`
