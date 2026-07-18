import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
test('CRM and Cost have tenant-scoped cloud targets with RLS', async () => {
  const sql = await Promise.all([
    readFile(new URL('../supabase/migrations/0011_crm_cost_schema.sql', import.meta.url), 'utf8'),
    readFile(new URL('../supabase/migrations/0026_cost_firebase_parity.sql', import.meta.url), 'utf8'),
    readFile(new URL('../supabase/migrations/0051_cost_firestore_migration_safety.sql', import.meta.url), 'utf8'),
  ]).then((parts) => parts.join('\n'));
  for (const table of ['crm_customers','crm_transactions','crm_rewards','crm_point_transactions','crm_reviews','cost_ingredients','cost_recipes','cost_price_history','cost_inventory_logs']) {
    assert.match(sql, new RegExp(`create table (?:if not exists )?public\\.${table}\\b`, 'i'));
    assert.match(sql, new RegExp(`alter table public\\.${table} enable row level security`, 'i'));
  }
  assert.match(sql, /purchase_price bigint/i);
  assert.match(sql, /alter column purchase_price type numeric/i);
  assert.match(sql, /alter column hpp_total type numeric/i);
  assert.match(sql, /commission_breakdown jsonb/i);
  assert.match(sql, /delta_percent numeric/i);
  assert.match(sql, /items jsonb/i);
  assert.match(sql, /include_overhead boolean/i);
  assert.match(sql, /suggested_price bigint/i);
  assert.match(sql, /responsible_chef text/i);
  assert.match(sql, /cost_price_history add column if not exists notes text/i);
  assert.match(sql, /cost_price_history add column if not exists updated_by text/i);
  for (const table of ['migration_runs', 'raw_firebase_documents', 'firebase_id_mappings', 'cleanup_audit', 'cost_recipe_products']) {
    assert.match(sql, new RegExp(`create table if not exists public\\.${table}\\b`, 'i'));
    assert.match(sql, new RegExp(`alter table public\\.${table} enable row level security`, 'i'));
  }
});
