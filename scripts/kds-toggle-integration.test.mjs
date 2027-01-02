import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const [kdsPage, orderService, cloudMigration, browserCloud] = await Promise.all([
  readFile(new URL('../backoffice/frontend/js/pages/kds.js', import.meta.url), 'utf8'),
  readFile(new URL('../backoffice/backend/src/services/OrderService.ts', import.meta.url), 'utf8'),
  readFile(new URL('../supabase/migrations/0036_kds_enabled_order_autocomplete.sql', import.meta.url), 'utf8'),
  readFile(new URL('../browser/nashty-cloud.mjs', import.meta.url), 'utf8'),
]);

test('Backoffice KDS settings expose an on-off toggle persisted as kdsEnabled', () => {
  assert.match(kdsPage, /id="cb-kds-enabled"/);
  assert.match(kdsPage, /kdsEnabled: document\.getElementById\('cb-kds-enabled'\)\.checked/);
  assert.match(kdsPage, /KDS Aktif/);
  assert.match(kdsPage, /Order POS langsung selesai saat KDS dimatikan/);
});

test('local and cloud order creation auto-complete orders when KDS is disabled', () => {
  assert.match(orderService, /const kdsEnabled = settingsMap\.kdsEnabled !== false/);
  assert.match(orderService, /kdsEnabled \? 'confirmed' : 'completed'/);
  assert.match(orderService, /kdsEnabled \? 'pending' : 'served'/);

  assert.match(cloudMigration, /create or replace function public\.kds_enabled_for_order/);
  assert.match(cloudMigration, /create trigger orders_apply_kds_enabled/);
  assert.match(cloudMigration, /create trigger order_items_apply_kds_enabled/);
  assert.match(cloudMigration, /key = 'kdsEnabled'/);
  assert.match(cloudMigration, /new\.order_status := 'completed'/);
  assert.match(cloudMigration, /new\.kitchen_status := 'completed'/);
});

test('KDS queue only reads active preparation statuses', () => {
  assert.match(browserCloud, /\.in\('order_status', \['confirmed', 'preparing', 'ready'\]\)/);
  assert.doesNotMatch(browserCloud, /\.in\('order_status', \[[^\]]*'completed'[^\]]*\]\)/);
});
