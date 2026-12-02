---
name: security-audit
description: Audit Node.js code for secret leaks, SQL risks & path escapes.
---

# Security Audit Workflow

Follow these steps whenever inspecting code for security issues:
1. Check file path helpers for directory traversal or missing `..` guards.
2. Flag hardcoded API keys, tokens, passwords, or `.env` leaks.
3. Verify SQL queries use parameterized placeholders (`$1`), never strings.
4. Report exact file paths, findings, and severity (`low | med | high`).
