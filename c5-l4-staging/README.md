# Lesson 5.4 — Staging Infrastructure & Environment Parity

Sample specifications, configuration templates, and environment flags for maintaining a zero-cost staging environment on Google Cloud Run and GitHub Actions.

## Environment Specifications

### 1. Cloud Run Microservices

| Property | Staging Service | Production Service |
| :--- | :--- | :--- |
| **GCP Project** | `lectory-staging` | `lectory-prod` |
| **Service Name** | `user-service-staging` | `user-service` |
| **Live URL (verified)** | `https://user-service-staging-4m6kzrjvqa-uc.a.run.app` | `https://user-service-4m6kzrjvqa-uc.a.run.app` |
| **Container Port** | `8080` (Cloud Run's default) | `8080` (Cloud Run's default) |
| **Idle Cost** | **$0 / month** (scales to zero instances) | Scales to zero instances |
| **Environment Variable** | `ENV=staging`, `FIREBASE_PROJECT_ID=lectory-staging` | `ENV=production`, `FIREBASE_PROJECT_ID=lectory-prod` |
| **Firestore Target** | Isolated database in project `lectory-staging` | Default database in project `lectory-prod` |
| **Invocation IAM** | `allUsers` → `roles/run.invoker` (transport only; every RPC still needs a Firebase ID token) | no bindings — anonymous calls get `403` |

> **The service is project- and environment-aware.** `services/user/main.go` reads `ENV` (surfaced in `/health` as `env`) and `FIREBASE_PROJECT_ID` (targets the project's Firestore database; falls back to Cloud Run metadata). By running in `lectory-staging`, staging mutations are physically separated from production records with zero blast radius. Production defaults safely to `lectory-prod` when running in its own container.

---

### 2. GitHub Actions Environment Configuration

Configure two environments under **Settings $\rightarrow$ Environments**:

1. **`staging` Environment:**
   - Secret: `GCP_SA_KEY_STAGING` (key for `lectory-backend-staging@lectory-staging.iam.gserviceaccount.com` — Cloud Run + Cloud Build deploy roles in `lectory-staging`).
   - Secret / Variable: `FIREBASE_PROJECT_ID=lectory-staging`.
   - Deployment branch: `main` (auto-deploy on merge).
2. **`production` Environment:**
   - Secret: `GCP_SA_KEY_PROD` (production deploy key in `lectory-prod` — added in **Lesson 5.5** when the ungated `deploy` job becomes the guarded `promote-prod`; until then production uses the repo-level `GCP_SA_KEY` from Lesson 4.4).
   - Secret / Variable: `FIREBASE_PROJECT_ID=lectory-prod`.
   - Protection rule: **Required Reviewers** (Human promotion gate).
   - Deployment branch: `main` (unlocked only after staging integration tests pass).

