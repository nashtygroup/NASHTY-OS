import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const migrationPath = resolve(__dirname, '../supabase/migrations/0048_crm_transaction_reenqueue_resets_attempts.sql');

test('re-enqueue resets attempts for non-synced transaction rows', async () => {
  const sql = await readFile(migrationPath, 'utf8');
  assert.match(sql, /create or replace function public\.enqueue_crm_transaction_sync_for_order_id\(p_order_id uuid\)/i);
  assert.match(sql, /sync_status = case[\s\S]*else 'pending'/i);
  assert.match(sql, /attempts = case[\s\S]*else 0/i);
  assert.match(sql, /last_error = case[\s\S]*else null/i);
  assert.match(sql, /next_attempt_at = case[\s\S]*else now\(\)/i);
  assert.match(sql, /where public\.crm_transaction_sync\.sync_status <> 'synced'/i);
});

test('re-enqueue function stays service-role only', async () => {
  const sql = await readFile(migrationPath, 'utf8');
  assert.match(sql, /revoke all on function public\.enqueue_crm_transaction_sync_for_order_id\(uuid\)\s+from public, anon, authenticated/i);
  assert.match(sql, /grant execute on function public\.enqueue_crm_transaction_sync_for_order_id\(uuid\)\s+to service_role/i);
});
