const { test } = require('node:test');
const assert = require('node:assert/strict');
const { originalTransaction, refundState } = require('../../src/services/sepayRefundWorker');

const bank = '12345678-aaaa-bbbb-cccc-123456789abc';
const id = '12345678-dddd-eeee-ffff-123456789abc';
const job = { order_id: 31, bank_account_id: bank, bank_reference: 'TRANSFER01', original_amount: '80000.00',
  transaction_id: id, amount: '55000.00', provider_refund_id: 'RF-ABC-31' };
const row = { id, bank_account_id: bank, transfer_type: 'in', amount_in: 80000, reference_number: 'TRANSFER01',
  transaction_content: 'Chuyen AGRISMART 31 tai cua hang' };

test('needs a unique original payment matching reference, account, amount and order', () => {
  assert.equal(originalTransaction([row], job), id);
  assert.equal(originalTransaction([row, row], job), null);
  assert.equal(originalTransaction([{ ...row, transaction_content: 'AGRISMART 312' }], job), null);
  assert.equal(originalTransaction([{ ...row, transfer_type: 'out' }], job), null);
  assert.equal(originalTransaction([{ ...row, bank_account_id: id }], job), null);
  assert.equal(originalTransaction([{ ...row, amount_in: 79000 }], job), null);
});

test('provider status, currency and amount must match the request', () => {
  const data = { transaction_id: id, refund_id: 'RF-ABC-31', amount: 55000, currency: 'VND', status: 'pending' };
  assert.equal(refundState(data, job), 'pending');
  assert.equal(refundState({ ...data, status: 'succeeded' }, job), 'succeeded');
  assert.equal(refundState({ ...data, status: 'failed' }, job), 'failed');
  assert.throws(() => refundState({ ...data, amount: 56000, status: 'succeeded' }, job), { status: 502 });
  assert.throws(() => refundState({ ...data, refund_id: 'RF-DIFFERENT' }, job), { status: 502 });
});
