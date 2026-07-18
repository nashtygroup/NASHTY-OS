import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const migrationPath = resolve(__dirname, '../supabase/migrations/0044_crm_transaction_sync_worker_schedule.sql');
const claimNextMigrationPath = resolve(__dirname, '../supabase/migrations/0046_crm_transaction_sync_claim_next_setof.sql');

async function migrationSql() {
  return readFile(migrationPath, 'utf8');
}

async function claimNextMigrationSql() {
  return readFile(claimNextMigrationPath, 'utf8');
}

test('worker scheduler migration enables cron and pg_net', async () => {
  const sql = await migrationSql();
  assert.match(sql, /create extension if not exists pg_net/i);
  assert.match(sql, /create extension if not exists pg_cron with schema pg_catalog/i);
  assert.match(sql, /cron\.schedule\(\s*'crm-transaction-sync-worker-every-minute'/i);
  assert.match(sql, /'\* \* \* \* \*'/);
});

test('worker scheduler uses vault secret names instead of hardcoded secrets', async () => {
  const sql = await migrationSql();
  assert.match(sql, /vault\.decrypted_secrets/i);
  assert.match(sql, /crm_transaction_sync_worker_project_url/);
  assert.match(sql, /crm_transaction_sync_worker_secret/);
  assert.match(sql, /x-crm-worker-secret/);
  assert.doesNotMatch(sql, /sb_secret_[A-Za-z0-9_-]+/);
  assert.doesNotMatch(sql, /-----BEGIN PRIVATE KEY-----/);
});

test('worker scheduler function is not executable by public clients', async () => {
  const sql = await migrationSql();
  assert.match(sql, /revoke all on function public\.invoke_crm_transaction_sync_worker\(\)\s+from public, anon, authenticated/i);
  assert.match(sql, /grant execute on function public\.invoke_crm_transaction_sync_worker\(\)\s+to postgres, service_role/i);
  assert.match(sql, /timeout_milliseconds := 25000/i);
});

test('worker claim-next rpc has no nullable order id argument for batch scheduler', async () => {
  const sql = await claimNextMigrationSql();
  assert.match(sql, /create function public\.claim_next_crm_transaction_sync\(\s*p_max_attempts integer default 3\s*\)/i);
  assert.match(sql, /returns setof public\.crm_transaction_sync/i);
  assert.match(sql, /for update skip locked/i);
  assert.match(sql, /attempts = attempts \+ 1/i);
  assert.match(sql, /grant execute on function public\.claim_next_crm_transaction_sync\(integer\)\s+to service_role/i);
  assert.doesNotMatch(sql, /p_order_id/);
});
