# Acme Cloud Security & Compliance Handbook

## Certifications & Data Residency

- **Compliance Attestations:** Acme Cloud maintains annual SOC 2 Type II and ISO 27001 audits covering all production control planes.
- **Regional Storage:** Customers choose `us-east`, `eu-central`, or `ap-northeast` at workspace creation; cross-region replication is disabled unless explicitly authorized.

## Access Controls & Audit Exports

- **Encryption Standards:** Customer documents are encrypted in transit with TLS 1.3 and at rest using envelope AES-256 keys.
- **Immutable Audit Logs:** Export sign-in history, billing actions, and document retrieval events in JSON Lines format via `SEC-EXPORT-04`.
- **Credential Rotation:** Workspace API tokens expire on a configurable 90-day policy and trigger email warnings 14 days prior.
