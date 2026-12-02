const { test } = require('node:test');
const assert = require('node:assert/strict');
const { refundAmounts } = require('../../src/services/refundAmounts');

const lines = [
  { product_id: 1, seller_id: 10, unit_price: '100000.00', quantity: 1 },
  { product_id: 2, seller_id: 11, unit_price: '100000.00', quantity: 1 },
];

test('allocates a shop voucher only to the seller that issued it', () => {
  assert.deepEqual(refundAmounts({ discount_seller_id: 10, discount_target: 'items', discount_amount: 20000 }, lines), [
    { productId: 1, amount: 80000, pointsRestored: 0 },
    { productId: 2, amount: 100000, pointsRestored: 0 },
  ]);
});

test('shipping discounts do not reduce merchandise refunds and spent points are reconciled', () => {
  assert.deepEqual(refundAmounts({ discount_target: 'shipping', discount_amount: 25000, points_discount: 300, points_used: 3 }, lines), [
    { productId: 1, amount: 99850, pointsRestored: 1 },
    { productId: 2, amount: 99850, pointsRestored: 2 },
  ]);
});

test('proportional rounding preserves the exact combined refund', () => {
  const [first, second] = refundAmounts({ discount_amount: '0.01' }, lines);
  assert.equal(first.amount, 100000);
  assert.equal(second.amount, 99999.99);
});
