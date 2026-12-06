const { test } = require('node:test');
const assert = require('node:assert/strict');
const { originalTransaction, refundState } = require('../../src/services/sepayRefundWorker');
const { bankPaymentStatus } = require('../../src/services/bankPaymentStatus');
const { nextWorkingDay } = require('../../src/services/workingDays');

test('keeps a manually confirmed bank transfer out of the refund queue until linked', () => {
  const paid = { payment_method: 'banking', payment_status: 'paid', payment_ref: 'BANK-MANUAL-31', status: 'confirmed', total: 125000 };
  assert.equal(bankPaymentStatus(paid, 125000, 'IN-1'), 'manual_review');
  assert.equal(bankPaymentStatus({ ...paid, status: 'cancelled' }, 125000, 'IN-1'), 'manual_review');
  assert.equal(bankPaymentStatus({ ...paid, payment_ref: 'SEPAY-IN-1' }, 125000, 'IN-1'), 'duplicate_reference');
  assert.equal(bankPaymentStatus({ ...paid, payment_ref: 'SEPAY-IN-1' }, 125000, 'IN-2'), 'already_paid');
});

test('only accepts the exact quoted whole-dong payment amount', () => {
  const order = { payment_method: 'banking', payment_status: 'unpaid', status: 'pending', total: 10000.51 };
  assert.equal(bankPaymentStatus(order, 10001, 'IN-1'), 'paid');
  assert.equal(bankPaymentStatus(order, 10000, 'IN-2'), 'amount_mismatch');
  assert.equal(bankPaymentStatus(order, 10000.99, 'IN-3'), 'amount_mismatch');
  assert.equal(bankPaymentStatus({ ...order, payment_expired: 1 }, 10001, 'IN-4'), 'late_payment');
});

test('calculates Vietnam deadlines through observed holidays and office closures', () => {
  assert.equal(nextWorkingDay(new Date('2026-12-31T15:30:00Z'), '').toISOString(), '2027-01-04T15:30:00.000Z');
  assert.equal(nextWorkingDay(new Date('2026-12-31T15:30:00Z'), '2027-01-04').toISOString(), '2027-01-05T15:30:00.000Z');
});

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
const { matchingOutgoing } = require('../../src/services/refundVerification');
test('matches only a unique outgoing refund with the same bank, reference, amount and order', () => {
  const transfer = { id: '456', account_number: '12345', reference_number: 'R-1', amount_out: '120000', amount_in: 0, transaction_content: 'HOAN AGRISMART23' };
  assert.equal(matchingOutgoing([transfer], 'R-1', 120000, '12345', 23), '456');
  assert.equal(matchingOutgoing([transfer], 'R-1', 120000, '12345', 24), null);
  assert.equal(matchingOutgoing([transfer], 'R-1', 120001, '12345', 23), null);
  assert.equal(matchingOutgoing([transfer, { ...transfer, id: '457' }], 'R-1', 120000, '12345', 23), null);
});
