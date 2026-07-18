# NASHTY OS

Main source of truth: [docs/PROJECT_SOURCE_OF_TRUTH.md](docs/PROJECT_SOURCE_OF_TRUTH.md).

## Quick Start

```bash
npm ci
npm test
npm run build
```

The generated Cloudflare artifact is written to `deploy/` and is intentionally ignored.

Focused operational commands:

```bash
npm run sync:firebase-customers:dry-run
npm run typecheck:sync
npm run test:e2e
```

The Firebase customer sync is read-only toward Firebase. Its manual and scheduled modes are documented in [README-sync.md](README-sync.md).

## Current Source Structure

- `pos/frontend`, `kds/frontend`, `backoffice/frontend`: maintainable source UIs.
- `crm/frontend`: bundled CRM browser entrypoint.
- `cost/frontend`: generated Cost deploy bundle; maintainable Cost source lives in `docs/nashty-cost-main`.
- `backoffice/backend`: legacy Express/SQLite runtime retained for local development and rollback until cloud cutover is approved.
- `supabase/migrations`: authoritative PostgreSQL schema and database functions.
- `supabase/functions`: Edge Functions and shared function kernel.
- `browser`: Supabase browser transport and Realtime facade.
- `scripts` and `tests`: build, migration, reconciliation, contract, and E2E checks.
- `docs`: the source of truth, financial formulas, and focused migration/audit evidence.
