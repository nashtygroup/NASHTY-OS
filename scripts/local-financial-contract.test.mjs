import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const [schema, database, orderService] = await Promise.all([
  readFile(new URL('../backoffice/backend/src/db/schema.sql', import.meta.url), 'utf8'),
  readFile(new URL('../backoffice/backend/src/db/database.ts', import.meta.url), 'utf8'),
  readFile(new URL('../backoffice/backend/src/services/OrderService.ts', import.meta.url), 'utf8'),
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
