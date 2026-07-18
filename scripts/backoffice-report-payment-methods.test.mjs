import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const [reportsRoute, financialService, apiClient, reportsPage] = await Promise.all([
  readFile(new URL('../backoffice/backend/src/routes/reports.ts', import.meta.url), 'utf8'),
  readFile(new URL('../backoffice/backend/src/services/FinancialCalculationService.ts', import.meta.url), 'utf8'),
  readFile(new URL('../api-client-v2.js', import.meta.url), 'utf8'),
  readFile(new URL('../backoffice/frontend/js/pages/business.js', import.meta.url), 'utf8'),
]);

test('sales report API includes payment-method breakdown in local and cloud modes', () => {
  assert.match(financialService, /static getSalesByPaymentMethod\(/);
  assert.match(reportsRoute, /const byPaymentMethod = FinancialCalculationService\.getSalesByPaymentMethod/);
  assert.match(reportsRoute, /data: \{ summary, dailySales, byOrderType, byPaymentMethod \}/);

  assert.match(apiClient, /payments\(method,amount,change_amount\)/);
  assert.match(apiClient, /byPaymentMethod/);
  assert.match(apiClient, /payment_method: method/);
});

test('sales report renders and exports Tunai as a payment method', () => {
  assert.match(reportsPage, /function reportPaymentMethodLabel\(/);
  assert.match(reportsPage, /cash:\s*'Tunai'/);
  assert.match(reportsPage, /tunai:\s*'Tunai'/);
  assert.match(reportsPage, /Per Metode Pembayaran/);
  assert.match(reportsPage, /Payment Method/);
  assert.match(reportsPage, /reportData\.sales\?\.byPaymentMethod/);
});
