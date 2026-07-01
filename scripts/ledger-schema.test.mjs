import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const migrationUrl = new URL('../supabase/migrations/0004_immutable_ledgers.sql', import.meta.url);

test('financial and operational ledgers are explicit and tenant scoped', async () => {
  const sql = await readFile(migrationUrl, 'utf8');

  for (const table of [
    'members', 'stock_movements', 'point_transactions', 'refunds',
    'refund_payments', 'audit_events', 'command_idempotency',
  ]) {
    assert.match(sql, new RegExp(`create table public\\.${table}\\b`, 'i'), `${table} is missing`);
    assert.match(sql, new RegExp(`alter table public\\.${table} enable row level security`, 'i'));
  }

  assert.match(sql, /quantity_delta\s+numeric\s*\(14,\s*3\)/i);
  assert.match(sql, /points_delta\s+bigint/i);
  assert.match(sql, /amount\s+bigint/i);
  assert.doesNotMatch(sql, /\b(real|double precision|money)\b/i);
});

test('ledger retries are idempotent and mutation is rejected', async () => {
  const sql = await readFile(migrationUrl, 'utf8');

  assert.match(sql, /unique\s*\(tenant_id,\s*outlet_id,\s*command_type,\s*idempotency_key\)/i);
  assert.match(sql, /unique\s*\(tenant_id,\s*source_type,\s*source_id,\s*movement_type\)/i);
  assert.match(sql, /unique\s*\(tenant_id,\s*source_type,\s*source_id,\s*transaction_type\)/i);
  assert.match(sql, /create trigger reject_stock_movement_mutation/i);
  assert.match(sql, /create trigger reject_point_transaction_mutation/i);
  assert.match(sql, /create trigger reject_refund_mutation/i);
  assert.match(sql, /create trigger reject_audit_event_mutation/i);
  assert.match(sql, /before truncate on public\.stock_movements/i);
  assert.match(sql, /foreign key \(tenant_id, outlet_id, order_id\) references public\.orders\(tenant_id, outlet_id, id\)/i);
  assert.match(sql, /raise exception 'append-only relation % cannot be %'/i);
});

test('authenticated clients receive read-only, scoped ledger access', async () => {
  const sql = await readFile(migrationUrl, 'utf8');

  assert.match(sql, /grant select on public\.stock_movements.*to authenticated/is);
  assert.match(sql, /grant select on public\.point_transactions.*to authenticated/is);
  assert.doesNotMatch(sql, /grant\s+(insert|update|delete).*to authenticated/i);
  assert.match(sql, /terminal_read_stock_movements/i);
  assert.match(sql, /terminal_read_point_transactions/i);
});
