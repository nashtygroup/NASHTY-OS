import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';
import test from 'node:test';

const utilsUrl = new URL('../kds/frontend/js/utils.js', import.meta.url);
const appUrl = new URL('../kds/frontend/js/app.js', import.meta.url);
const ordersRouteUrl = new URL('../backoffice/backend/src/routes/orders.ts', import.meta.url);
const cloudUrl = new URL('../browser/nashty-cloud.mjs', import.meta.url);

test('KDS sound setting treats inactive string values as disabled', async () => {
  const source = await readFile(utilsUrl, 'utf8');
  const sandbox = { window: {}, CFG: { soundEnabled: true } };
  vm.createContext(sandbox);
  vm.runInContext(`${source}\nthis.settingBool = settingBool; this.productionMinutes = productionMinutes;`, sandbox);

  for (const value of [false, 'false', '0', 'off', 'inactive', 'disabled', 'no']) {
    assert.equal(sandbox.settingBool(value), false);
  }
  assert.equal(sandbox.settingBool(true), true);
  assert.equal(sandbox.productionMinutes({ products: { production_time_minutes: '17' } }), 17);
});

test('KDS order sync uses backoffice production time fields', async () => {
  const [app, ordersRoute, cloud] = await Promise.all([
    readFile(appUrl, 'utf8'),
    readFile(ordersRouteUrl, 'utf8'),
    readFile(cloudUrl, 'utf8'),
  ]);

  assert.match(app, /pt:\s*productionMinutes\(it\)/);
  assert.match(ordersRoute, /p\.production_time/);
  assert.match(ordersRoute, /LEFT JOIN products p ON oi\.product_id = p\.id/);
  assert.match(cloud, /products\(production_time_minutes\)/);
  assert.match(cloud, /production_time:\s*Number\(item\.products\?\.production_time_minutes\) \|\| 10/);
});
