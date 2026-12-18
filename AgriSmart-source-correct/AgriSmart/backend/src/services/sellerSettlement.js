const cents = value => Math.round(Number(value || 0) * 100);
const { decryptSensitive } = require('../lib/sensitiveDocuments');

function settlementAmounts(row) {
  const gross = cents(row.gross);
  const returned = cents(row.returned);
  const offer = row.discount_target !== 'shipping' && Number(row.discount_seller_id) === Number(row.seller_id)
    ? Math.min(gross, cents(row.discount_amount)) : 0;
  const returnedDiscount = gross ? Number(BigInt(offer) * BigInt(returned) / BigInt(gross)) : 0;
  const returnedNet = returned - returnedDiscount;
  const payable = Math.max(0, gross - offer - returnedNet);
  const fee = cents(row.fee);
  const prepared = cents(row.prepared_amount);
  const paid = row.payout_status === 'paid' ? prepared : 0;
  return {
    gross: gross / 100,
    seller_discount: offer / 100,
    returned_net: returnedNet / 100,
    payable: payable / 100,
    fee: fee / 100,
    prepared_amount: prepared / 100,
    paid_amount: paid / 100,
    balance: (Math.max(0, payable - fee) - paid) / 100,
  };
}

async function settlementList(db, filters) {
  const where = ["o.status = 'completed'", "o.payment_status = 'paid'", 'p.seller_id IS NOT NULL'];
  const params = [];
  if (filters.sellerId) {
    where.push('p.seller_id = ?');
    params.push(filters.sellerId);
  }
  if (filters.orderId) {
    where.push('o.id = ?');
    params.push(filters.orderId);
  }
  const [rows] = await db.query(
    `SELECT o.id AS order_id, p.seller_id, COALESCE(NULLIF(sp.farm_name, ''), seller.name) AS seller_name,
       sp.bank_account_name, sp.bank_name, sp.bank_account_no, sp.tax_id,
       o.payment_method, o.created_at, o.discount_target, o.discount_amount,
       COALESCE(o.discount_seller_id, m.seller_id) AS discount_seller_id,
       SUM(oi.unit_price * oi.quantity) AS gross,
       SUM(CASE WHEN f.id IS NULL THEN 0 ELSE oi.unit_price * oi.quantity END) AS returned,
       payout.status AS payout_status, payout.amount AS prepared_amount, payout.fee, payout.paid_at,
       payout.transfer_reference
     FROM orders o JOIN order_items oi ON oi.order_id = o.id
     JOIN products p ON p.id = oi.product_id JOIN users seller ON seller.id = p.seller_id
     LEFT JOIN seller_profiles sp ON sp.user_id = seller.id
     LEFT JOIN promotions m ON m.code = o.discount_code
     LEFT JOIN order_item_refunds f ON f.order_id = o.id AND f.product_id = oi.product_id
     LEFT JOIN seller_payouts payout ON payout.order_id = o.id AND payout.seller_id = p.seller_id
     WHERE ${where.join(' AND ')}
     GROUP BY o.id, o.payment_method, o.created_at, o.discount_target, o.discount_amount, o.discount_seller_id,
       p.seller_id, sp.farm_name, sp.bank_account_name, sp.bank_name, sp.bank_account_no, sp.tax_id,
       seller.name, m.seller_id, payout.status, payout.amount,
       payout.fee, payout.paid_at, payout.transfer_reference
     ORDER BY o.id DESC, p.seller_id LIMIT 100`, params,
  );
  return rows.map(row => ({
    order_id: Number(row.order_id), seller_id: Number(row.seller_id), seller_name: row.seller_name,
    ...(filters.includeBank ? {
      bank_account_name: decryptSensitive(row.bank_account_name) || null,
      bank_name: decryptSensitive(row.bank_name) || null,
      bank_account_no: decryptSensitive(row.bank_account_no) || null,
      tax_id: decryptSensitive(row.tax_id) || null,
    } : {}),
    payment_method: row.payment_method, payout_status: row.payout_status,
    paid_at: row.paid_at, transfer_reference: row.transfer_reference, ...settlementAmounts(row),
  }));
}

module.exports = { settlementAmounts, settlementList };
