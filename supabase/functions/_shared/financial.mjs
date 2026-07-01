const MAX_RATE_BPS = 10_000;
const BPS_DENOMINATOR = 10_000n;

function requireNonNegativeSafeInteger(value, field) {
  if (!Number.isSafeInteger(value) || value < 0) {
    throw new TypeError(`${field} must be a non-negative safe integer`);
  }
}

function requireRate(value, field) {
  if (!Number.isSafeInteger(value) || value < 0 || value > MAX_RATE_BPS) {
    throw new RangeError(`${field} must be a safe integer between 0 and ${MAX_RATE_BPS}`);
  }
}

function toSafeNumber(value, field) {
  const result = Number(value);
  if (!Number.isSafeInteger(result)) {
    throw new RangeError(`${field} exceeds the JavaScript safe integer range`);
  }
  return result;
}

function applyBasisPoints(amount, rateBps) {
  return (BigInt(amount) * BigInt(rateBps) + BPS_DENOMINATOR / 2n) / BPS_DENOMINATOR;
}

/**
 * Calculate an order in integer rupiah. Percentage rates use basis points:
 * 1,100 = 11% and 500 = 5%.
 */
export function calculateOrderTotals({
  subtotal,
  discount = 0,
  taxRateBps = 0,
  serviceChargeRateBps = 0,
}) {
  requireNonNegativeSafeInteger(subtotal, 'subtotal');
  requireNonNegativeSafeInteger(discount, 'discount');
  requireRate(taxRateBps, 'taxRateBps');
  requireRate(serviceChargeRateBps, 'serviceChargeRateBps');

  const cappedDiscount = Math.min(discount, subtotal);
  const base = subtotal - cappedDiscount;
  const taxBigInt = applyBasisPoints(base, taxRateBps);
  const serviceChargeBigInt = applyBasisPoints(base, serviceChargeRateBps);
  const totalBigInt = BigInt(base) + taxBigInt + serviceChargeBigInt;

  return {
    subtotal,
    discount: cappedDiscount,
    base,
    tax: toSafeNumber(taxBigInt, 'tax'),
    serviceCharge: toSafeNumber(serviceChargeBigInt, 'serviceCharge'),
    total: toSafeNumber(totalBigInt, 'total'),
  };
}
