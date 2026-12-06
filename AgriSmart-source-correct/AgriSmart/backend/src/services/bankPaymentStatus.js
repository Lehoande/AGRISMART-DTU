function bankPaymentStatus(order, amount, reference) {
  if (!order || order.payment_method !== 'banking') return 'unmatched_reference';
  if (order.payment_ref === `SEPAY-${reference}`) return 'duplicate_reference';
  if (/^BANK-MANUAL-/.test(order.payment_ref || '') && ['paid', 'refunded'].includes(order.payment_status)) {
    return 'manual_review';
  }
  if (order.status === 'cancelled') return 'late_payment';
  if (order.payment_status === 'paid') return 'already_paid';
  if (Number(order.payment_expired)) return 'late_payment';
  return amount === Math.round(Number(order.total)) ? 'paid' : 'amount_mismatch';
}

module.exports = { bankPaymentStatus };
