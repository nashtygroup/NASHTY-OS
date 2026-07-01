import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const [financialService, orderService, apiClient, backofficeBusiness, posApi] = await Promise.all([
  readFile(new URL('../backoffice/backend/src/services/FinancialCalculationService.ts', import.meta.url), 'utf8'),
  readFile(new URL('../backoffice/backend/src/services/OrderService.ts', import.meta.url), 'utf8'),
  readFile(new URL('../api-client-v2.js', import.meta.url), 'utf8'),
  readFile(new URL('../backoffice/frontend/js/pages/business.js', import.meta.url), 'utf8'),
  readFile(new URL('../pos/frontend/js/api.js', import.meta.url), 'utf8'),
]);

test('local sales reports keep gross sales separate from refunds', () => {
  assert.match(financialService, /total_refund/);
  assert.match(financialService, /netSales = Number\(summary\?\.gross_sales \|\| 0\)[\s\S]*- totalRefund/);
  assert.match(orderService, /INSERT INTO payments[\s\S]*-Math\.abs\(amount\)/);
  assert.doesNotMatch(orderService, /UPDATE orders SET order_status = 'cancelled', payment_status = 'cancelled'/);
});

test('cloud sales reports use gross minus discount minus refund for net sales', () => {
  assert.match(apiClient, /async function cloudRefundTotal/);
  assert.match(apiClient, /summary\.net_sales = summary\.gross_sales - summary\.total_discount - summary\.total_refund/);
  assert.doesNotMatch(apiClient.match(/async function cloudReportSales[\s\S]*?return \{ success: true, data: \{ summary/)?.[0] || '', /sum\.net_sales \+= numberOrZero\(order\.total\)/);
  assert.match(posApi, /const netSales = grossSales - totalDiscount - totalRefund/);
});

test('backoffice report shows refund separately and does not subtract tax from net sales', () => {
  assert.match(backofficeBusiness, /\['Refund', Number\(sum\.total_refund \|\| sum\.refund_total \|\| 0\)\]/);
  assert.match(backofficeBusiness, /\['Refund', fr\(tRefund\)/);
  assert.match(backofficeBusiness, /\['Net Sales', fr\(nSales\)/);
  assert.doesNotMatch(backofficeBusiness, /Using discount as proxy for refund/);
  assert.doesNotMatch(backofficeBusiness, /nSales - tax - sc/);
});
