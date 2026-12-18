const router = require('express').Router();
const pool = require('../db');
const { auth, allowRoles } = require('../middleware');
const AppError = require('../lib/AppError');
const asyncHandler = require('../lib/asyncHandler');
const { positiveInt } = require('../lib/validate');
const { settlementList } = require('../services/sellerSettlement');
const { decryptSensitive } = require('../lib/sensitiveDocuments');

router.use(auth(), allowRoles('admin'));

async function auditBankDetailsAccess(actorId, summary) {
  try {
    await pool.query('INSERT INTO admin_audit_log (actor_id, action, target_type, summary) VALUES (?, ?, ?, ?)',
      [actorId, 'seller_bank_details_viewed', 'seller_payout', summary]);
  } catch (error) {
    console.error('[admin-audit] Unable to record bank-details access:', error.message);
  }
}

router.get('/', asyncHandler(async (req, res) => {
  const orderId = req.query.order ? positiveInt(req.query.order, 'order_id') : null;
  const sellerId = req.query.sellerId ? positiveInt(req.query.sellerId, 'seller_id') : null;
  await auditBankDetailsAccess(req.user.id, 'Quản trị viên xem tài khoản nhận chi trả của người bán.');
  res.set('Cache-Control', 'private, no-store').json(await settlementList(pool, { orderId, sellerId, includeBank: true }));
}));

router.get('/sellers-summary', asyncHandler(async (req, res) => {
  await auditBankDetailsAccess(req.user.id, 'Quản trị viên xem danh sách tài khoản ngân hàng người bán.');
  const [sellers] = await pool.query(
    `SELECT sp.user_id AS seller_id, sp.farm_name, sp.status, sp.bank_account_name, sp.bank_name, sp.bank_account_no, sp.tax_id,
            u.name AS representative_name, u.email, u.phone
     FROM seller_profiles sp
     JOIN users u ON u.id = sp.user_id
     ORDER BY sp.farm_name ASC`,
  );
  const settlements = await settlementList(pool, { includeBank: true });
  const bySeller = new Map();
  for (const s of settlements) {
    const agg = bySeller.get(s.seller_id) || { order_count: 0, gross: 0, fee: 0, paid_amount: 0, pending_amount: 0 };
    agg.order_count += 1;
    agg.gross += s.gross;
    agg.fee += s.fee;
    agg.paid_amount += s.paid_amount;
    agg.pending_amount += Math.max(0, s.balance);
    bySeller.set(s.seller_id, agg);
  }
  res.set('Cache-Control', 'private, no-store').json(sellers.map(row => ({
    ...row,
    bank_account_name: decryptSensitive(row.bank_account_name),
    bank_name: decryptSensitive(row.bank_name),
    bank_account_no: decryptSensitive(row.bank_account_no),
    tax_id: decryptSensitive(row.tax_id),
    ...(bySeller.get(Number(row.seller_id)) || { order_count: 0, gross: 0, fee: 0, paid_amount: 0, pending_amount: 0 }),
  })));
}));

router.post('/:orderId/:sellerId/:action', asyncHandler(async (req, res) => {
  const orderId = positiveInt(req.params.orderId, 'order_id');
  const sellerId = positiveInt(req.params.sellerId, 'seller_id');
  const { action } = req.params;
  if (!['prepare', 'record', 'cancel'].includes(action)) throw new AppError(400, 'Thao tác không hợp lệ.');
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const [[order]] = await conn.query(
      "SELECT id FROM orders WHERE id = ? AND status = 'completed' AND payment_status = 'paid' FOR UPDATE", [orderId],
    );
    if (!order) throw new AppError(409, 'Đơn chưa hoàn thành và thanh toán.');
    const [[payout]] = await conn.query('SELECT * FROM seller_payouts WHERE order_id = ? AND seller_id = ? FOR UPDATE', [orderId, sellerId]);
    if (action === 'prepare') {
      if (payout) throw new AppError(409, 'Đơn đã có khoản chi trả cho gian hàng.');
      const [settlement] = await settlementList(conn, { orderId, sellerId });
      const fee = req.body.fee;
      if (!settlement || !Number.isSafeInteger(fee) || fee < 0 || fee >= settlement.payable) {
        throw new AppError(400, 'Không có tiền hàng để chi trả hoặc phí nhập chưa hợp lệ.');
      }
      const amount = Math.round((settlement.payable - fee) * 100) / 100;
      await conn.query(
        'INSERT INTO seller_payouts (order_id, seller_id, amount, fee, prepared_by) VALUES (?, ?, ?, ?, ?)',
        [orderId, sellerId, amount, fee, req.user.id],
      );
      await conn.commit();
      return res.status(201).json({ status: 'prepared', amount });
    }
    if (!payout) throw new AppError(404, 'Khoản chi trả chưa được chuẩn bị.');
    if (action === 'cancel') {
      if (payout.status !== 'prepared') throw new AppError(409, 'Khoản chi trả đã được ghi nhận.');
      await conn.query('DELETE FROM seller_payouts WHERE order_id = ? AND seller_id = ?', [orderId, sellerId]);
      await conn.commit();
      return res.json({ status: 'cancelled' });
    }
    const reference = typeof req.body.reference === 'string' ? req.body.reference.trim() : '';
    if (reference.length < 4 || reference.length > 100 || req.body.amount !== Number(payout.amount)) {
      throw new AppError(400, 'Nhập mã giao dịch và xác nhận đúng số tiền đã chuyển.');
    }
    if (payout.status === 'paid' && payout.transfer_reference !== reference) {
      throw new AppError(409, 'Khoản chi trả đã được ghi nhận bằng mã giao dịch khác.');
    }
    if (payout.status !== 'paid') {
      await conn.query(
        `UPDATE seller_payouts SET status = 'paid', transfer_reference = ?, paid_at = NOW(), recorded_by = ?
         WHERE order_id = ? AND seller_id = ?`, [reference, req.user.id, orderId, sellerId],
      );
    }
    await conn.commit();
    return res.json({ status: 'paid', amount: Number(payout.amount) });
  } catch (error) {
    await conn.rollback();
    if (error.code === 'ER_DUP_ENTRY') throw new AppError(409, 'Giao dịch hoặc khoản chi trả đã được ghi nhận.');
    throw error;
  } finally {
    conn.release();
  }
}));

module.exports = router;
