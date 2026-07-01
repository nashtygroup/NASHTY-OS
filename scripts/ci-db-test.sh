#!/usr/bin/env bash
set -euo pipefail
: "${DATABASE_URL:?DATABASE_URL is required}"
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 <<'SQL'
create schema if not exists auth;
create schema if not exists extensions;
do $$ begin create role anon nologin; exception when duplicate_object then null; end $$;
do $$ begin create role authenticated nologin; exception when duplicate_object then null; end $$;
do $$ begin create role service_role nologin; exception when duplicate_object then null; end $$;
create table if not exists auth.users(id uuid primary key);
create or replace function auth.uid() returns uuid language sql stable as $$ select null::uuid $$;
SQL
for migration in supabase/migrations/*.sql; do psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f "$migration" >/dev/null; done
node scripts/sqlite-cutover.mjs export shared/database/nashty.db migration-artifacts/sqlite-export.json
node scripts/sqlite-cutover.mjs import-sql migration-artifacts/sqlite-export.json migration-artifacts/import.sql
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f migration-artifacts/import.sql >/dev/null
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f migration-artifacts/import.sql >/dev/null
node scripts/reconcile-cutover.mjs migration-artifacts/sqlite-export.json "$DATABASE_URL"
