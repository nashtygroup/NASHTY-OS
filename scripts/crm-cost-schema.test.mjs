import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
test('CRM and Cost have tenant-scoped cloud targets with RLS', async () => {
  const sql = await Promise.all([
    readFile(new URL('../supabase/migrations/0011_crm_cost_schema.sql', import.meta.url), 'utf8'),
    readFile(new URL('../supabase/migrations/0026_cost_firebase_parity.sql', import.meta.url), 'utf8'),
  ]).then((parts) => parts.join('\n'));
  for (const table of ['crm_customers','crm_transactions','crm_rewards','crm_point_transactions','crm_reviews','cost_ingredients','cost_recipes','cost_price_history','cost_inventory_logs']) {
    assert.match(sql, new RegExp(`create table (?:if not exists )?public\\.${table}\\b`, 'i'));
    assert.match(sql, new RegExp(`alter table public\\.${table} enable row level security`, 'i'));
  }
  assert.match(sql, /purchase_price bigint/i);
  assert.match(sql, /items jsonb/i);
  assert.match(sql, /include_overhead boolean/i);
  assert.match(sql, /suggested_price bigint/i);
  assert.match(sql, /responsible_chef text/i);
});
