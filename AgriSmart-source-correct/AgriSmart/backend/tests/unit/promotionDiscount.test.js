const { test } = require('node:test');
const assert = require('node:assert/strict');
const { promotionDiscount } = require('../../src/services/promotionDiscount');

const lines = [
  { product: { seller_id: 1, price: '50000' }, quantity: 2 },
  { product: { seller_id: 2, price: '40000' }, quantity: 1 },
];

test('shipping voucher discounts the shipping fee only', () => {
  assert.equal(promotionDiscount({ discount_target: 'shipping', discount_percent: 50 }, lines, 140000, 25000), 12500);
  assert.equal(promotionDiscount({ discount_target: 'shipping', discount_percent: 100 }, lines, 140000, 25000), 25000);
});

test('shipping voucher cannot be consumed on an already free delivery', () => {
  assert.throws(() => promotionDiscount({ discount_target: 'shipping', discount_percent: 100 }, lines, 250000, 0), /miễn phí/);
});

test('shop vouchers still apply only to their own products and global codes to the full item subtotal', () => {
  assert.equal(promotionDiscount({ seller_id: 1, discount_percent: 10 }, lines, 140000, 25000), 10000);
  assert.equal(promotionDiscount({ discount_percent: 10 }, lines, 140000, 25000), 14000);
  assert.throws(() => promotionDiscount({ seller_id: 3, discount_percent: 10 }, lines, 140000, 25000), /đủ điều kiện/);
});
