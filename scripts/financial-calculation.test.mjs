import assert from 'node:assert/strict';
import test from 'node:test';

import { calculateOrderTotals } from '../supabase/functions/_shared/financial.mjs';

const fixtures = [
  ['SNY-0187', 129_000, 0, 14_190, 6_450, 149_640],
  ['SNY-0186', 55_000, 0, 6_050, 2_750, 63_800],
  ['SNY-0185', 115_000, 10_000, 11_550, 5_250, 121_800],
  ['SNY-0184', 97_000, 0, 10_670, 4_850, 112_520],
  ['SNY-0183', 165_000, 0, 18_150, 8_250, 191_400],
];

test('matches documented SNY-0183 through SNY-0187 totals exactly', () => {
  for (const [orderNumber, subtotal, discount, tax, serviceCharge, total] of fixtures) {
    assert.deepEqual(
      calculateOrderTotals({ subtotal, discount, taxRateBps: 1_100, serviceChargeRateBps: 500 }),
      { subtotal, discount, base: subtotal - discount, tax, serviceCharge, total },
      orderNumber,
    );
  }
});

test('caps discount at subtotal and never creates a negative payable amount', () => {
  assert.deepEqual(
    calculateOrderTotals({ subtotal: 10_000, discount: 99_000, taxRateBps: 1_100, serviceChargeRateBps: 500 }),
    { subtotal: 10_000, discount: 10_000, base: 0, tax: 0, serviceCharge: 0, total: 0 },
  );
});

test('uses deterministic half-up rounding at fractional rupiah boundaries', () => {
  assert.equal(calculateOrderTotals({ subtotal: 50, taxRateBps: 100 }).tax, 1);
  assert.equal(calculateOrderTotals({ subtotal: 49, taxRateBps: 100 }).tax, 0);
});

test('rejects unsafe, fractional, negative, and invalid rate inputs', () => {
  for (const input of [
    { subtotal: 1.5 },
    { subtotal: -1 },
    { subtotal: Number.MAX_SAFE_INTEGER, taxRateBps: 10_000 },
    { subtotal: 1, taxRateBps: 10_001 },
  ]) {
    assert.throws(() => calculateOrderTotals(input), /safe integer|between/i);
  }
});
