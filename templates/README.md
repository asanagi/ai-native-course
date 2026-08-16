# Reusable Templates

Starting points referenced by the lessons. Copy into your project and adapt — the lessons build each one up and explain every part.

| File | Used in | Purpose |
| --- | --- | --- |
| `firestore.rules` | Lesson 2.8 | Default-deny + defense-in-depth rules (the Admin SDK backend is the only trusted writer) |
| `deploy-web.yml` | Lesson 2.5 | GitHub Actions: build the marketing site → deploy to its Cloudflare Worker |
| `deploy-app.yml` | Lesson 2.6 | GitHub Actions: build the app shell → deploy to its Cloudflare Worker |
| `deploy-api.yml` | Lesson 2.8 | GitHub Actions: build Go → deploy to Cloud Run (no Dockerfile) |
| `fly.toml` | Lesson 2.8 | fly.io app config for long-running / stateful workloads (voice, Class 5) |
