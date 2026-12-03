const { test } = require('node:test');
const assert = require('node:assert/strict');
const { settlementAmounts } = require('../../src/services/sellerSettlement');

const base = { seller_id: 7, gross: '100000.00', returned: '40000.00', discount_target: 'items', discount_amount: '10000.00' };

test('deducts only seller-funded vouchers and removes returned merchandise', () => {
  const owner = settlementAmounts({ ...base, discount_seller_id: 7 });
  assert.equal(owner.seller_discount, 10000);
  assert.equal(owner.returned_net, 36000);
  assert.equal(owner.balance, 54000);
  assert.equal(settlementAmounts({ ...base, discount_seller_id: 8 }).balance, 60000);
  assert.equal(settlementAmounts({ ...base, discount_seller_id: null }).balance, 60000);
});

test('prepared payout is visible before it becomes a recorded payment', () => {
  const row = { ...base, fee: '1500.00', prepared_amount: '58500.00' };
  assert.equal(settlementAmounts({ ...row, payout_status: 'prepared' }).paid_amount, 0);
  assert.equal(settlementAmounts({ ...row, payout_status: 'paid' }).balance, 0);
});

test('a later refund surfaces an overpayment without changing the transfer', () => {
  const row = settlementAmounts({ ...base, payout_status: 'paid', prepared_amount: '100000.00' });
  assert.equal(row.paid_amount, 100000);
  assert.equal(row.balance, -40000);
});
