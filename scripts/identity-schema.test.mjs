import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const migrationUrl = new URL('../supabase/migrations/0002_terminal_identity.sql', import.meta.url);
const coreMigrationUrl = new URL('../supabase/migrations/0001_core_schema.sql', import.meta.url);

test('terminal identity migration stores only hashed staff-session credentials', async () => {
  const sql = await readFile(migrationUrl, 'utf8');
  const fullSchema = `${await readFile(coreMigrationUrl, 'utf8')}\n${sql}`;

  for (const table of ['terminal_devices', 'staff_sessions', 'staff_login_attempts']) {
    assert.match(sql, new RegExp(`create table public\\.${table}\\b`, 'i'), `${table} is missing`);
  }

  assert.match(sql, /token_hash\s+text\s+not null/i);
  assert.match(sql, /check\s*\(token_hash\s*~\s*'\^\[0-9a-f\]\{64\}\$'\)/i);
  assert.doesNotMatch(sql, /\b(raw_token|session_token|pin)\s+(text|varchar)/i);
  assert.match(fullSchema, /pin_hash\s+text\s+not null/i);
});

test('terminal assignments and staff sessions cannot cross tenant or outlet boundaries', async () => {
  const sql = await readFile(migrationUrl, 'utf8');

  assert.match(sql, /unique\s*\(tenant_id,\s*outlet_id,\s*id\)/i);
  assert.match(sql, /foreign key\s*\(tenant_id,\s*outlet_id,\s*terminal_id\)/i);
  assert.match(sql, /foreign key\s*\(tenant_id,\s*staff_id\)/i);
  assert.match(sql, /auth_user_id\s+uuid\s+not null\s+unique/i);
  assert.match(sql, /revoked_at\s+timestamptz/i);
});

test('PIN abuse is persisted with a three-attempt five-minute lockout contract', async () => {
  const sql = await readFile(migrationUrl, 'utf8');

  assert.match(sql, /failed_attempts\s+integer\s+not null\s+default 0/i);
  assert.match(sql, /locked_until\s+timestamptz/i);
  assert.match(sql, /max_failed_attempts\s+integer\s+not null\s+default 3/i);
  assert.match(sql, /lockout_seconds\s+integer\s+not null\s+default 300/i);
  assert.match(sql, /attempted_at\s+timestamptz\s+not null\s+default now\(\)/i);
});

test('staff sessions have a one-hour absolute and idle timeout contract', async () => {
  const sql = await readFile(migrationUrl, 'utf8');
  const timeoutMigration = await readFile(new URL('../supabase/migrations/0030_staff_session_idle_timeout.sql', import.meta.url), 'utf8');

  assert.match(sql, /staff_session_seconds\s+integer\s+not null\s+default 3600/i);
  assert.match(sql, /staff_session_idle_seconds\s+integer\s+not null\s+default 3600/i);
  assert.match(sql, /check\s*\(staff_session_seconds between 300 and 3600\)/i);
  assert.match(sql, /check\s*\(staff_session_idle_seconds between 300 and 3600\)/i);
  assert.match(timeoutMigration, /add column if not exists staff_session_idle_seconds/i);
  assert.match(timeoutMigration, /staff_session_seconds = least\(staff_session_seconds, 3600\)/i);
});
