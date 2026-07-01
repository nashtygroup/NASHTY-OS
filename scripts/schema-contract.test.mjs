import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const migrationUrl = new URL('../supabase/migrations/0001_core_schema.sql', import.meta.url);
const fkIndexMigrationUrl = new URL('../supabase/migrations/0020_cover_foreign_key_indexes.sql', import.meta.url);

test('core migration defines the operational tables and production-safe data types', async () => {
  const sql = await readFile(migrationUrl, 'utf8');
  const requiredTables = [
    'tenants', 'outlets', 'staff_profiles', 'categories', 'products',
    'modifier_groups', 'modifier_options', 'product_modifiers', 'shifts',
    'orders', 'order_items', 'order_item_modifiers', 'payments', 'settings',
  ];

  for (const table of requiredTables) {
    assert.match(sql, new RegExp(`create table public\\.${table}\\b`, 'i'), `${table} is missing`);
  }

  assert.match(sql, /gen_random_uuid\(\)/i);
  assert.match(sql, /timestamptz/i);
  assert.doesNotMatch(sql, /\b(real|double precision|money)\b/i);

  for (const moneyColumn of ['unit_price', 'subtotal', 'discount', 'tax', 'service_charge', 'total', 'amount']) {
    assert.match(sql, new RegExp(`${moneyColumn}\\s+bigint\\b`, 'i'), `${moneyColumn} must use bigint rupiah`);
  }
});

test('core migration is tenant scoped and enables RLS on every exposed table', async () => {
  const sql = await readFile(migrationUrl, 'utf8');

  for (const table of ['outlets', 'staff_profiles', 'categories', 'products', 'orders', 'settings']) {
    assert.match(sql, new RegExp(`alter table public\\.${table} enable row level security`, 'i'));
  }

  assert.match(sql, /unique\s*\(tenant_id,\s*outlet_id,\s*idempotency_key\)/i);
  assert.match(sql, /check\s*\(discount <= subtotal\)/i);
});

test('foreign-key advisor migration covers POS, KDS, and backoffice hot paths', async () => {
  const sql = [
    await readFile(migrationUrl, 'utf8'),
    await readFile(fkIndexMigrationUrl, 'utf8'),
  ].join('\n');

  for (const index of [
    'orders_tenant_outlet_fk_idx',
    'orders_tenant_shift_fk_idx',
    'orders_tenant_staff_fk_idx',
    'order_items_order_idx',
    'order_item_modifiers_tenant_order_item_fk_idx',
    'payments_order_idx',
    'manager_approvals_tenant_outlet_order_fk_idx',
    'shift_reports_tenant_shift_fk_idx',
    'staff_sessions_tenant_staff_fk_idx',
    'terminal_devices_tenant_outlet_fk_idx',
  ]) {
    assert.match(sql, new RegExp(`create index(?: if not exists)? ${index}\\b`, 'i'), `${index} is missing`);
  }
});
