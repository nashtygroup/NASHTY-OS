import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const migrationPath = resolve(__dirname, '../supabase/migrations/0047_firebase_customers_sync_worker_schedule.sql');
const handlerPath = resolve(__dirname, '../supabase/functions/firebase-customers-sync-worker/handler.ts');
const indexPath = resolve(__dirname, '../supabase/functions/firebase-customers-sync-worker/index.ts');
const quotaFixMigrationPath = resolve(__dirname, '../supabase/migrations/0053_firebase_customers_sync_quota_fix.sql');

test('original firebase customers scheduler uses pg_net and is replaced by the quota fix', async () => {
  const sql = await readFile(migrationPath, 'utf8');
  assert.match(sql, /create or replace function public\.invoke_firebase_customers_sync_worker\(\)/i);
  assert.match(sql, /net\.http_post/i);
  assert.match(sql, /cron\.schedule/i);
  assert.match(sql, /firebase-customers-sync-worker-every-minute/);
  assert.match(sql, /'\* \* \* \* \*'/);
  assert.match(sql, /\/functions\/v1\/firebase-customers-sync-worker/);
  assert.match(sql, /timeout_milliseconds := 25000/i);
});

test('firebase customers scheduler reuses vault secrets without hardcoded credentials', async () => {
  const sql = await readFile(migrationPath, 'utf8');
  assert.match(sql, /vault\.decrypted_secrets/i);
  assert.match(sql, /crm_transaction_sync_worker_project_url/);
  assert.match(sql, /crm_transaction_sync_worker_secret/);
  assert.match(sql, /x-crm-worker-secret/);
  assert.doesNotMatch(sql, /sb_secret_[A-Za-z0-9_-]+/);
  assert.doesNotMatch(sql, /-----BEGIN PRIVATE KEY-----/);
});

test('firebase customers worker is read-only toward Firebase and writes only Supabase members', async () => {
  const handler = await readFile(handlerPath, 'utf8');
  assert.match(handler, /listCustomersPage\(input:/);
  assert.match(handler, /Firestore customers query/);
  assert.match(handler, /\.from\('members'\)[\s\S]*\.upsert\(rows, \{ onConflict: 'tenant_id,legacy_id' \}\)/);
  assert.match(handler, /upsertMembers\(\[row\]\)/);
  assert.match(handler, /transformCustomer/);
  assert.doesNotMatch(handler, /createTransaction/);
  assert.doesNotMatch(handler, /Firestore create/);
  assert.doesNotMatch(handler, /method: 'POST'[\s\S]*documents\/customers/);
});

test('firebase customers worker requires internal secret header and tenant env', async () => {
  const handler = await readFile(handlerPath, 'utf8');
  const index = await readFile(indexPath, 'utf8');
  assert.match(handler, /CRM_TRANSACTION_SYNC_WORKER_SECRET/);
  assert.match(handler, /x-crm-worker-secret/);
  assert.match(handler, /optionalString\(body\.tenantId\)/);
  assert.match(handler, /FIREBASE_CUSTOMERS_SYNC_TENANT_ID/);
  assert.match(index, /FIREBASE_PROJECT_ID/);
  assert.match(index, /FIREBASE_CLIENT_EMAIL/);
  assert.match(index, /FIREBASE_PRIVATE_KEY/);
});

test('firebase customers sync stores a private checkpoint and no longer runs every minute', async () => {
  const sql = await readFile(quotaFixMigrationPath, 'utf8');
  assert.match(sql, /create table if not exists public\.firebase_customers_sync_state/i);
  assert.match(sql, /bootstrap_page_token/i);
  assert.match(sql, /cursor_updated_at/i);
  assert.match(sql, /retry_after/i);
  assert.match(sql, /alter table public\.firebase_customers_sync_state enable row level security/i);
  assert.match(sql, /firebase-customers-sync-worker-every-five-minutes/i);
  assert.match(sql, /'\*\/5 \* \* \* \*'/);
  assert.doesNotMatch(sql, /cron\.schedule\([\s\S]*'\* \* \* \* \*'/i);
});
