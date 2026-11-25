---
name: migration-check
description: Review PostgreSQL 16 schema migrations for safe indexes & locks.
---

# PostgreSQL 16 Migration Check

Follow these steps when reviewing database schema changes:
1. Confirm `CREATE INDEX CONCURRENTLY` on large existing tables.
2. Check every `UP` change has a clean `DOWN` rollback path.
3. Warn on `NOT NULL` columns added without a safe default.
4. Keep migrations compatible with PostgreSQL 16 strict SQL.
