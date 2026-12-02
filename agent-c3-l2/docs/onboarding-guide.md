# Acme Cloud Customer Onboarding Guide

## Initial Workspace Provisioning

- **Admin Verification:** Organization owners verify domain ownership via DNS TXT record before inviting team members.
- **Default Groups:** Every workspace initializes `Admins`, `Editors`, and `Read-Only Reviewers` permission groups.

## Identity & Document Sync Setup

- **Single Sign-On:** Enterprise workspaces connect Okta, Microsoft Entra ID, or Google Workspace via SAML 2.0 metadata upload.
- **Document Folder Ingestion:** Point the workspace connector at approved Markdown or text folders rather than raw internal repositories.
- **Go-Live Checklist (`CHK-ONBOARD-01`):** Confirm billing contact, SLA notification email, and primary regional storage before importing production records.
