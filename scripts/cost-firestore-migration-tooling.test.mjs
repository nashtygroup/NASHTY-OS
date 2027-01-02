import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const scriptUrl = new URL('./migrate-cost-firestore-to-supabase.mjs', import.meta.url);
const migrationUrl = new URL('../supabase/migrations/0051_cost_firestore_migration_safety.sql', import.meta.url);

test('Cost Firestore migration tooling is explicit, read-only guarded, and auditable', async () => {
  const script = await readFile(scriptUrl, 'utf8');
  assert.match(script, /FIREBASE_READ_ONLY !== 'true'/);
  assert.match(script, /FIREBASE_COST_CREDENTIALS_PATH is required/);
  assert.match(script, /FIREBASE_COST_PROJECT_ID is required/);
  assert.match(script, /cost-firestore-migration/);
  assert.match(script, /credential project_id is/);
  assert.match(script, /collection\('settings'\)\.limit\(1\)/);
  assert.doesNotMatch(script, /applicationDefault\(/);
  assert.doesNotMatch(script, /process\.env\.FIREBASE_SERVICE_ACCOUNT_PATH/);
  assert.doesNotMatch(script, /GOOGLE_APPLICATION_CREDENTIALS/);
  assert.match(script, /Default mode is dry-run/i);
  assert.match(script, /if \(arg === '--execute'\) args\.execute = true/);
  assert.match(script, /Firebase write blocked/);
  assert.match(script, /status: validation\.errors\.length > 0 \? 'BLOCKED' : args\.execute \? 'SUCCESS' : 'PARTIAL_SUCCESS'/);
  assert.match(script, /rawArchive/);
  assert.match(script, /firebase_id_mappings/);
  assert.match(script, /cleanup_audit/);
  assert.match(script, /tenant_id,migration_run_id,table_name,record_id,action/);
  assert.match(script, /cost_recipe_products/);
  assert.match(script, /delta_percent: asNumber\(doc\.data\.delta\)/);
});

test('Cost Firestore safety migration preserves audit and rollback substrate', async () => {
  const sql = await readFile(migrationUrl, 'utf8');
  assert.match(sql, /alter column cost_amount type numeric/i);
  assert.match(sql, /commission_breakdown jsonb not null default '\{\}'::jsonb/i);
  assert.match(sql, /create table if not exists public\.migration_runs/i);
  assert.match(sql, /create table if not exists public\.raw_firebase_documents/i);
  assert.match(sql, /create table if not exists public\.firebase_id_mappings/i);
  assert.match(sql, /create table if not exists public\.cleanup_audit/i);
  assert.match(sql, /unique \(tenant_id, migration_run_id, table_name, record_id, action\)/i);
  assert.match(sql, /create table if not exists public\.cost_recipe_products/i);
  assert.doesNotMatch(sql, /truncate\s+.*cascade/i);
});
