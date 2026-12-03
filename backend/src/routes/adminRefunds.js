const router = require('express').Router();
const pool = require('../db');
const { auth, allowRoles } = require('../middleware');
const AppError = require('../lib/AppError');
const asyncHandler = require('../lib/asyncHandler');
const { positiveInt } = require('../lib/validate');
const { issueType, getOrder, getAmounts, findAmount, assertEligible, recordRefund } = require('../services/orderRefunds');
const { sepayConfig, queueSepayRefund } = require('../services/sepayRefundWorker');

router.use(auth(), allowRoles('admin'));

router.get('/', asyncHandler(async (_req, res) => {
  const [rows] = await pool.query(
    `SELECT c.id, c.order_id, c.product_id, u.name AS buyer_name, p.name AS product_name,
            r.amount, r.transfer_reference, r.recorded_at, j.status AS automatic_status,
            j.provider_refund_id, j.last_error, o.payment_method,
            EXISTS (SELECT 1 FROM payment_webhook_events e WHERE e.order_id = o.id AND e.provider = 'sepay' AND e.status = 'paid') AS sepay_payment,
            (prior.id IS NOT NULL AND r.id IS NULL) AS duplicate
     FROM complaints c JOIN orders o ON o.id = c.order_id JOIN users u ON u.id = c.user_id
     LEFT JOIN products p ON p.id = c.product_id
     LEFT JOIN order_item_refunds r ON r.complaint_id = c.id
     LEFT JOIN sepay_refund_jobs j ON j.order_id = c.order_id AND j.product_id = c.product_id
     LEFT JOIN order_item_refunds prior ON prior.order_id = c.order_id AND prior.product_id = c.product_id
     WHERE c.issue_type = ? AND c.return_status = 'received' AND c.product_id IS NOT NULL
       AND (r.id IS NOT NULL OR (c.status IN ('submitted','investigating') AND o.status = 'completed' AND o.payment_status = 'paid'))
     ORDER BY r.id IS NULL DESC, c.id DESC LIMIT 100`, [issueType],
  );
  const amountCache = new Map();
  for (const row of rows) {
    if (row.recorded_at || row.duplicate) continue;
    if (!amountCache.has(row.order_id)) {
      const order = await getOrder(pool, row.order_id);
      amountCache.set(row.order_id, await getAmounts(pool, order).catch(error => {
        if (error instanceof AppError && error.status === 409) return null;
        throw error;
      }));
    }
    const amounts = amountCache.get(row.order_id);
    if (amounts?.some(line => line.productId === Number(row.product_id))) row.amount = findAmount(amounts, row.product_id).amount;
  }
  const config = sepayConfig();
  res.json(rows.map(row => ({ ...row, automatic_available: !!config && Number.isSafeInteger(Number(row.amount))
    && Number(row.amount) > 0 && row.payment_method === 'banking' && !!row.sepay_payment,
    automatic_environment: config?.environment ?? null })));
}));

router.post('/:id/sepay', asyncHandler(async (req, res) => {
  if (req.body.confirm !== true) throw new AppError(400, 'Cần xác nhận khoản hoàn qua SePay.');
  const job = await queueSepayRefund(positiveInt(req.params.id, 'id'), req.body.confirmed_amount, req.user.id);
  res.status(202).json(job);
}));

router.post('/:id/record', asyncHandler(async (req, res) => {
  const id = positiveInt(req.params.id, 'id');
  const reference = typeof req.body.transfer_reference === 'string' ? req.body.transfer_reference.trim() : '';
  if (reference.length > 100) throw new AppError(400, 'Mã giao dịch quá dài.');
  const confirmedAmount = req.body.confirmed_amount;
  if (typeof confirmedAmount !== 'number' || !Number.isFinite(confirmedAmount) || confirmedAmount < 0) {
    throw new AppError(400, 'Thiếu số tiền đã xác nhận.');
  }
  const [[target]] = await pool.query('SELECT order_id FROM complaints WHERE id = ?', [id]);
  if (!target) throw new AppError(404, 'Không tìm thấy yêu cầu đổi trả.');
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const order = await getOrder(conn, target.order_id, true);
    const [[complaint]] = await conn.query(
      'SELECT * FROM complaints WHERE id = ? AND order_id = ? FOR UPDATE', [id, target.order_id],
    );
    const [[existing]] = await conn.query('SELECT id, amount, transfer_reference FROM order_item_refunds WHERE complaint_id = ?', [id]);
    if (existing && Number(existing.amount) === confirmedAmount && (existing.transfer_reference || '') === reference) {
      await conn.commit();
      return res.json(existing);
    }
    assertEligible(order, complaint);
    const [[automatic]] = await conn.query(
      "SELECT complaint_id FROM sepay_refund_jobs WHERE order_id = ? AND product_id = ? AND status <> 'failed'",
      [order.id, complaint.product_id],
    );
    if (automatic) throw new AppError(409, 'Đang có lệnh hoàn SePay. Hãy đối soát trước khi ghi nhận thủ công.');
    const [[already]] = await conn.query(
      'SELECT id FROM order_item_refunds WHERE order_id = ? AND product_id = ?', [order.id, complaint.product_id],
    );
    if (already) throw new AppError(409, 'Mặt hàng này đã được hoàn tiền từ một yêu cầu khác.');
    const amounts = await getAmounts(conn, order);
    const { amount, pointsRestored } = findAmount(amounts, complaint.product_id);
    if (confirmedAmount !== amount) throw new AppError(409, 'Số tiền đã thay đổi. Hãy tải lại dữ liệu.');
    if (amount > 0 && reference.length < 4) throw new AppError(400, 'Nhập mã giao dịch của khoản đã chuyển.');
    if (!amount && reference) throw new AppError(400, 'Khoản hoàn 0 đồng không cần mã giao dịch.');
    const refund = await recordRefund(conn, order, complaint, amounts, { amount, pointsRestored }, reference, req.user.id);
    await conn.commit();
    res.status(201).json(refund);
  } catch (error) {
    await conn.rollback();
    if (error.code === 'ER_DUP_ENTRY') throw new AppError(409, 'Mã giao dịch hoặc mặt hàng đã được ghi nhận hoàn tiền.');
    throw error;
  } finally {
    conn.release();
  }
}));

module.exports = router;
