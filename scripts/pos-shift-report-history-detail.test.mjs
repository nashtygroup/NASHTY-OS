import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const [posApp, apiClient, posIndex, serviceWorker] = await Promise.all([
  readFile(new URL('../pos/frontend/js/app.js', import.meta.url), 'utf8'),
  readFile(new URL('../api-client-v2.js', import.meta.url), 'utf8'),
  readFile(new URL('../pos/frontend/index.html', import.meta.url), 'utf8'),
  readFile(new URL('../pos/frontend/sw.js', import.meta.url), 'utf8'),
]);

test('historical shift reports fetch the orders belonging to the selected shift', () => {
  assert.match(apiClient, /async getByShift\(shiftId\)/);
  assert.match(apiClient, /\.eq\('shift_id', shiftId\)/);
  assert.match(apiClient, /API\.request\(`\/orders\/shift\/\$\{shiftId\}`\)/);
  assert.match(posApp, /API\.orders\.getByShift\(options\.shiftId\)/);
  assert.doesNotMatch(posApp, /renderLaporan\(\{ orders: \[\], shiftId: shift\.id, settlement: shift/);
});

test('historical shift payment rows retain transaction counts from fetched orders', () => {
  assert.match(posApp, /function mergeSettlementPaymentRows\(paymentRows, breakdown\)/);
  assert.match(posApp, /count: matchedRow \? matchedRow\.count : 0/);
  assert.match(posApp, /pms = mergeSettlementPaymentRows\(pms, breakdown\)/);
});

test('historical shift product rows are derived from the fetched order items', () => {
  assert.match(posApp, /var pM = \{\}; done\.forEach/);
  assert.match(posApp, /pM\[it\.n\]\.qty \+= it\.qty/);
  assert.match(posApp, /pM\[it\.n\]\.rev \+= it\.p \* it\.qty/);
  assert.match(posApp, /await renderLaporan\(\{ shiftId: shift\.id, settlement: shift/);
});

test('POS cache keys refresh the report implementation after deployment', () => {
  assert.match(posIndex, /api-client-v2\.js\?v=20260716-shift-report-details/);
  assert.match(posIndex, /shared\/receipt-format\.js\?v=20260717-thermal-report-columns/);
  assert.match(posIndex, /js\/app\.js\?v=20260717-thermal-report-columns/);
  assert.match(serviceWorker, /nashty-pos-v17-default-dine-in/);
});
