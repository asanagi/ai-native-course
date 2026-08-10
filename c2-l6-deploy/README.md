# Lesson 2.6 — The Deployment Pipeline

Push to `main` → deployed. Frontend to Cloudflare, backend to Cloud Run (fly.io variant shown).

## What's here

- `.github/workflows/deploy.yml` — build Lit → Cloudflare, build Go → Cloud Run
- Deploy configs; the fly.io variant uses [`../templates/fly.toml`](../templates/fly.toml)

## The loop (Segment 6)

```bash
git add -A && git commit -m "visible change" && git push origin main
# watch both jobs in the Actions tab → verify live → revert the commit to roll back
```

## Required GitHub secrets (Settings → Secrets and variables → Actions)

- `CLOUDFLARE_API_TOKEN`
- `GCP_SA_KEY` (Cloud Run service-account key)
- fly.io token (for the variant)

> All credentials live in GitHub encrypted secrets — nothing is ever committed.
> Starter workflow: [`../templates/deploy.yml`](../templates/deploy.yml).
