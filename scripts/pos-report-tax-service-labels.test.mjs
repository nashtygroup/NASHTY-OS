import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const [app, history] = await Promise.all([
  readFile(new URL('../pos/frontend/js/app.js', import.meta.url), 'utf8'),
  readFile(new URL('../pos/frontend/js/history.js', import.meta.url), 'utf8'),
]);

test('POS laporan labels use configured tax and service rates', () => {
  assert.match(app, /function posRateLabel\(name, value, fallback\)/);
  assert.match(app, /var taxLabel = posTaxLabel\(\)/);
  assert.match(app, /var serviceLabel = posServiceLabel\(\)/);
  assert.match(app, /lR\(taxLabel, fr\(tTax\)/);
  assert.match(app, /lR\(serviceLabel, fr\(tSvc\)/);
  assert.match(app, /row\(s\.taxLabel \|\| posTaxLabel\(\), money\(s\.tTax\)\)/);
  assert.match(app, /row\(s\.serviceLabel \|\| posServiceLabel\(\), money\(s\.tSvc\)\)/);
  assert.doesNotMatch(app, /lR\('Pajak \(11%\)'/);
  assert.doesNotMatch(app, /lR\('Service \(5%\)'/);
  assert.doesNotMatch(app, /row\('Pajak \(11%\)'/);
  assert.doesNotMatch(app, /row\('Service \(5%\)'/);
});

test('POS history receipt labels prefer order rates and fall back to active settings', () => {
  assert.match(history, /function historyTaxLabel\(h\)/);
  assert.match(history, /function historyServiceLabel\(h\)/);
  assert.match(history, /taxRateBps: o\.tax_rate_bps/);
  assert.match(history, /serviceChargeRateBps: o\.service_charge_rate_bps/);
  assert.match(history, /const taxLabel = historyTaxLabel\(h\)/);
  assert.match(history, /const serviceLabel = historyServiceLabel\(h\)/);
  assert.doesNotMatch(history, /Pajak \(11%\)/);
  assert.doesNotMatch(history, /Service \(5%\)/);
  assert.doesNotMatch(history, /Pajak 11%/);
  assert.doesNotMatch(history, /Service 5%/);
});
