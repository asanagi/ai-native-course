# Lesson 5.3 — The Integration Test Harness & Token Minting

Sample code for an authentic, headless integration testing harness that validates Connect-RPC services against real Google Cloud services without fragile UI automation.

## Run integration tests

```bash
cd course-samples/c5-l3-harness/services/user

# Local mode: Boots the real handler on httptest against real cloud Firestore
go test -v -tags=integration ./...

# Remote staging mode: Points client at deployed Cloud Run staging URL
USER_SERVICE_URL="https://user-service-staging-4m6kzrjvqa-uc.a.run.app" go test -v -tags=integration ./...
```

## What's included

- **Headless Token Minter (`mintTestIDToken`):**
  - Calls `authClient.CustomToken(ctx, uid)` using a GCP Service Account key.
  - Exchanges the custom claim via HTTP POST to the Google Identity Toolkit endpoint (`signInWithCustomToken`).
  - Returns an authentic, Google-signed RS256 Firebase ID token.
- **Two-Mode Test Harness (`setupIntegrationClient`):**
  - If `USER_SERVICE_URL` is empty $\rightarrow$ boots the real handler locally on `httptest.NewServer`.
  - If `USER_SERVICE_URL` is set $\rightarrow$ points the Connect client at the remote staging Cloud Run service.
  - **Identical test body** in both modes.
- **Build Tag Gating:** Isolated in `services/user/integration_test.go` behind `//go:build integration` so standard `go test ./...` stays offline.
