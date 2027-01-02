import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const [schema, database, orderService, settingsService, backofficePos, posCart, feeToggleMigration] = await Promise.all([
  readFile(new URL('../backoffice/backend/src/db/schema.sql', import.meta.url), 'utf8'),
  readFile(new URL('../backoffice/backend/src/db/database.ts', import.meta.url), 'utf8'),
  readFile(new URL('../backoffice/backend/src/services/OrderService.ts', import.meta.url), 'utf8'),
  readFile(new URL('../backoffice/backend/src/services/SettingsService.ts', import.meta.url), 'utf8'),
  readFile(new URL('../backoffice/frontend/js/pages/pos.js', import.meta.url), 'utf8'),
  readFile(new URL('../pos/frontend/js/cart.js', import.meta.url), 'utf8'),
  readFile(new URL('../supabase/migrations/0033_tax_service_toggle_settings.sql', import.meta.url), 'utf8'),
]);

test('local product schema and migrations include Cost HPP columns used by reports', () => {
  for (const column of ['hpp_bahan', 'overhead', 'labor', 'biaya_lain', 'total_hpp', 'margin', 'commission_info']) {
    assert.match(
      schema,
      new RegExp(`${column}\\s+(?:REAL|TEXT)`, 'i'),
      `${column} must exist in fresh SQLite schema`,
    );
  }

  assert.match(database, /const productColumns[\s\S]*total_hpp/);
  assert.match(database, /ALTER TABLE products ADD COLUMN \$\{column\}/);
});

test('local OrderService rounds tax and service charge to integer rupiah like cloud orders', () => {
  assert.match(orderService, /const calculatedTax = Math\.round\(baseAmount \* \(taxRate \/ 100\)\)/);
  assert.match(orderService, /const calculatedServiceCharge = Math\.round\(baseAmount \* \(scRate \/ 100\)\)/);
  assert.match(orderService, /const calculatedTotal = baseAmount \+ calculatedTax \+ calculatedServiceCharge/);
  assert.doesNotMatch(orderService, /const calculatedTax = baseAmount \* \(taxRate \/ 100\)/);
});

test('POS tax and service charge settings have visible toggles and affect calculations', () => {
  assert.match(backofficePos, /id="taxEnabled" type="checkbox"/);
  assert.match(backofficePos, /id="serviceChargeEnabled" type="checkbox"/);
  assert.match(backofficePos, /taxEnabled: document\.getElementById\('taxEnabled'\)\.checked/);
  assert.match(backofficePos, /serviceChargeEnabled: document\.getElementById\('serviceChargeEnabled'\)\.checked/);
  assert.match(settingsService, /ORDER BY CASE WHEN outlet_id IS NULL THEN 0 ELSE 1 END/);
  assert.match(posCart, /settingOn\(settings\.taxEnabled, true\) \? Number\(settings\.taxRate \?\? 11\) : 0/);
  assert.match(posCart, /settingOn\(settings\.serviceChargeEnabled,[\s\S]*\? Number\(settings\.serviceCharge \?\? 5\) : 0/);
});

test('cloud settings sync tax and service toggles into outlet formula columns', () => {
  assert.match(feeToggleMigration, /key = 'taxEnabled'/);
  assert.match(feeToggleMigration, /key = 'serviceChargeEnabled'/);
  assert.match(feeToggleMigration, /create trigger settings_sync_outlet_fee_settings/);
  assert.match(feeToggleMigration, /create trigger outlets_keep_fee_settings/);
});
