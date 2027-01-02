import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';

const __dirname = dirname(fileURLToPath(import.meta.url));
const migrationPath = resolve(__dirname, '../supabase/migrations/0043_crm_transaction_auto_sync_outbox.sql');

async function migrationSql() {
  return readFile(migrationPath, 'utf8');
}

test('auto sync migration prepares nullable mapping fields and retry timestamps', async () => {
  const sql = await migrationSql();
  assert.match(sql, /alter table public\.crm_transaction_sync\s+alter column firebase_customer_id drop not null/i);
  assert.match(sql, /add column if not exists next_attempt_at timestamptz/i);
  assert.match(sql, /add column if not exists last_attempt_at timestamptz/i);
});

test('auto sync migration enqueues only eligible paid member orders', async () => {
  const sql = await migrationSql();
  assert.match(sql, /create or replace function public\.enqueue_crm_transaction_sync_for_order_id/i);
  assert.match(sql, /v_order\.payment_status <> 'paid'/i);
  assert.match(sql, /v_order\.member_id is null/i);
  assert.match(sql, /v_order\.deleted_at is not null/i);
  assert.match(sql, /v_order\.voided_at is not null/i);
  assert.match(sql, /v_order\.order_status in \('voided', 'cancelled'\)/i);
  assert.match(sql, /'pos_' \|\| v_order\.id::text/i);
  assert.match(sql, /on conflict \(tenant_id, order_id\) do update/i);
  assert.match(sql, /where public\.crm_transaction_sync\.sync_status <> 'synced'/i);
});

test('auto sync migration adds trigger and atomic claim rpc for service role', async () => {
  const sql = await migrationSql();
  assert.match(sql, /create trigger orders_enqueue_crm_transaction_sync/i);
  assert.match(sql, /after insert or update of payment_status, order_status, deleted_at, voided_at, member_id, order_number/i);
  assert.match(sql, /create or replace function public\.claim_crm_transaction_sync/i);
  assert.match(sql, /for update skip locked/i);
  assert.match(sql, /attempts = attempts \+ 1/i);
  assert.match(sql, /revoke all on function public\.claim_crm_transaction_sync/i);
  assert.match(sql, /grant execute on function public\.claim_crm_transaction_sync\(uuid, integer\)\s+to service_role/i);
});
