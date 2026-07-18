import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';

const __dirname = dirname(fileURLToPath(import.meta.url));
const migrationPath = resolve(__dirname, '../supabase/migrations/0042_crm_transaction_sync.sql');

async function migrationSql() {
  return readFile(migrationPath, 'utf8');
}

test('crm transaction sync migration creates the expected mapping table contract', async () => {
  const sql = await migrationSql();

  assert.match(sql, /create table if not exists public\.crm_transaction_sync/i);
  assert.match(sql, /tenant_id uuid not null references public\.tenants\(id\)/i);
  assert.match(sql, /order_id uuid not null references public\.orders\(id\)/i);
  assert.match(sql, /firebase_customer_id text not null/i);
  assert.match(sql, /firebase_transaction_id text/i);
  assert.match(sql, /sync_status text not null default 'pending'/i);
  assert.match(sql, /check \(sync_status in \('pending', 'processing', 'synced', 'failed', 'conflict'\)\)/i);
  assert.match(sql, /unique \(tenant_id, order_id\)/i);
});

test('crm transaction sync migration keeps client access closed', async () => {
  const sql = await migrationSql();

  assert.match(sql, /alter table public\.crm_transaction_sync enable row level security/i);
  assert.match(sql, /revoke all on public\.crm_transaction_sync from anon, authenticated/i);
  assert.match(sql, /create policy no_client_access on public\.crm_transaction_sync/i);
  assert.match(sql, /using \(false\)/i);
  assert.match(sql, /with check \(false\)/i);
});

test('crm transaction sync migration adds operational indexes', async () => {
  const sql = await migrationSql();

  assert.match(sql, /crm_transaction_sync_status_idx/i);
  assert.match(sql, /on public\.crm_transaction_sync \(sync_status\)/i);
  assert.match(sql, /crm_transaction_sync_tenant_idx/i);
  assert.match(sql, /on public\.crm_transaction_sync \(tenant_id\)/i);
  assert.match(sql, /crm_transaction_sync_order_idx/i);
  assert.match(sql, /on public\.crm_transaction_sync \(order_id\)/i);
});
