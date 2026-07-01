# NASHTY OS

Main source of truth: [docs/PROJECT_SOURCE_OF_TRUTH.md](docs/PROJECT_SOURCE_OF_TRUTH.md).

## Quick Start

```bash
npm ci
npm test
npm run build
```

The generated Cloudflare artifact is written to `deploy/` and is intentionally ignored.

## Current Source Structure

- `pos/frontend`, `kds/frontend`, `backoffice/frontend`, `crm/frontend`, `cost/frontend`: maintainable module UIs.
- `backoffice/backend`: legacy Express/SQLite runtime retained for local development and rollback until cloud cutover is approved.
- `supabase/migrations`: authoritative PostgreSQL schema and database functions.
- `supabase/functions`: Edge Functions and shared function kernel.
- `browser`: Supabase browser transport and Realtime facade.
- `scripts` and `tests`: build, migration, reconciliation, contract, and E2E checks.
