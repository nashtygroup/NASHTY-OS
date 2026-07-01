import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import vm from 'node:vm';

test('cloud orders are normalized for legacy POS history renderers', async () => {
  const source = await readFile(new URL('../api-client-v2.js', import.meta.url), 'utf8');
  const sandbox = {
    window: {
      NashtyCloud: { enabled: false },
      NashtyConfig: { getApiBaseUrl: () => '' },
    },
    localStorage: { getItem: () => null },
    crypto: { randomUUID: () => '00000000-0000-4000-8000-000000000000' },
  };
  vm.runInNewContext(`${source};globalThis.normalizeCloudOrderForTest = normalizeCloudOrder;`, sandbox);

  const order = sandbox.normalizeCloudOrderForTest({
    id: 'order-1',
    order_number: 'SNY-20260623-0002',
    order_type: 'dine-in',
    table_number: 'T01',
    guest_count: '4',
    created_at: '2026-06-23T08:00:00+00:00',
    total: '63800',
    order_items: [{ product_name: 'Ayam Bakar Madu', quantity: '1', unit_price: '55000' }],
    payments: [{ method: 'tunai' }],
  });

  assert.equal(order.order_type, 'dine');
  assert.equal(order.payment_method, 'Tunai');
  assert.equal(order.guestCount, 4);
  assert.equal(order.items[0].name, 'Ayam Bakar Madu');
  assert.equal(order.items[0].quantity, 1);
  assert.equal(order.total, 63800);
  assert.equal(Number.isNaN(new Date(order.created_at).getTime()), false);
});

test('cloud API client bridges legacy Backoffice GET reads', async () => {
  const source = await readFile(new URL('../api-client-v2.js', import.meta.url), 'utf8');
  assert.match(source, /async function handleCloudRequest/);
  assert.match(source, /url\.pathname === '\/dashboard\/kpi'/);
  assert.match(source, /url\.pathname === '\/dashboard\/weekly-chart'/);
  assert.match(source, /url\.pathname === '\/categories'/);
  assert.match(source, /url\.pathname === '\/products'/);
  assert.match(source, /url\.pathname === '\/modifiers'/);
  assert.match(source, /url\.pathname\.startsWith\('\/settings\/'\)/);
});
