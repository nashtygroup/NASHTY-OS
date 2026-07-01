import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const migrationUrl = new URL('../supabase/migrations/0003_rls.sql', import.meta.url);

test('RLS derives tenant and outlet from an active authenticated terminal', async () => {
  const sql = await readFile(migrationUrl, 'utf8');

  assert.match(sql, /create schema if not exists private/i);
  assert.match(sql, /create or replace function private\.current_terminal_context\(\)/i);
  assert.match(sql, /security definer/i);
  assert.match(sql, /set search_path = ''/i);
  assert.match(sql, /auth\.uid\(\) is not null/i);
  assert.match(sql, /td\.status = 'active'/i);
  assert.match(sql, /td\.revoked_at is null/i);
  assert.match(sql, /revoke all on function private\.current_terminal_context\(\) from public/i);
});

test('authenticated terminals receive outlet-scoped reads and no direct financial writes', async () => {
  const sql = await readFile(migrationUrl, 'utf8');

  for (const table of ['categories', 'products', 'orders', 'order_items', 'payments', 'shifts', 'settings']) {
    assert.match(sql, new RegExp(`create policy [\\s\\S]*? on public\\.${table}\\s+for select\\s+to authenticated`, 'i'), `${table} read policy is missing`);
  }

  assert.match(sql, /revoke all on all tables in schema public from anon, authenticated/i);
  assert.doesNotMatch(sql, /grant\s+(insert|update|delete|all)[^;]*\s+to authenticated/i);
  assert.doesNotMatch(sql, /create policy[\s\S]*?for\s+(insert|update|delete|all)\s+to authenticated/i);
});

test('RLS helpers are statement-cached and every read compares both tenant and outlet where applicable', async () => {
  const sql = await readFile(migrationUrl, 'utf8');

  assert.match(sql, /tenant_id = \(select \(private\.current_terminal_context\(\)\)\.tenant_id\)/i);
  assert.match(sql, /outlet_id = \(select \(private\.current_terminal_context\(\)\)\.outlet_id\)/i);
  assert.match(sql, /create index terminal_devices_auth_active_idx/i);
});
