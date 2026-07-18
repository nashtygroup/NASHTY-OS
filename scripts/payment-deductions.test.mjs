import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import vm from 'node:vm';

async function loadPaymentDeductionCalculator() {
  const source = await readFile(new URL('../pos/frontend/js/app.js', import.meta.url), 'utf8');
  const start = source.indexOf('const POS_PAYMENT_DEDUCTION_RULES =');
  const endMarker = '    function mergeSettlementPaymentRows';
  const end = source.indexOf(endMarker, start);

  assert.notEqual(start, -1, 'payment deduction rules must exist in POS app');
  assert.notEqual(end, -1, 'payment deduction calculator must exist in POS app');

  const context = {
    fr: value => `Rp ${Number(value).toLocaleString('id-ID')}`
  };
  const calculationSource = `${source.slice(start, end)}\n` +
    'this.rules = POS_PAYMENT_DEDUCTION_RULES;\n' +
    'this.calculate = calculatePaymentDeductions;';
  vm.runInNewContext(calculationSource, context);
  return context;
}

test('debit non-BCA deducts one percent of the payment total', async () => {
  const { calculate } = await loadPaymentDeductionCalculator();

  const [result] = calculate([{ label: 'Debit', count: 1, total: 200_000 }]);

  assert.equal(result.commissionAmount, 2_000);
  assert.equal(result.totalDeduction, 2_000);
  assert.equal(result.netReceived, 198_000);
});

test('GoFood adds Rp1,000 for every transaction', async () => {
  const { calculate } = await loadPaymentDeductionCalculator();

  const [result] = calculate([{ label: 'GoFood', count: 3, total: 300_000 }]);

  assert.equal(result.commissionAmount, 60_000);
  assert.equal(result.fixedFeeAmount, 3_000);
  assert.equal(result.totalDeduction, 63_000);
  assert.equal(result.netReceived, 237_000);
});
