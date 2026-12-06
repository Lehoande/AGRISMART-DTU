const router = require('express').Router();
const pool = require('../db');
const { auth, allowRoles } = require('../middleware');
const AppError = require('../lib/AppError');
const asyncHandler = require('../lib/asyncHandler');
const { positiveInt } = require('../lib/validate');
const { issueType, getOrder, getAmounts, findAmount, assertEligible, recordRefund } = require('../services/orderRefunds');
const { sepayConfig, queueSepayRefund } = require('../services/sepayRefundWorker');
const { notifyUser } = require('../services/notificationService');
const { nextWorkingDay } = require('../services/workingDays');
const { verifyOutgoingRefund, reserveVerifiedRefund } = require('../services/refundVerification');

router.use(auth(), allowRoles('admin'));

router.get('/late-payments', asyncHandler(async (_req, res) => {
  const [rows] = await pool.query(
    `SELECT e.id, e.order_id, e.transfer_amount AS amount, e.transaction_reference AS incoming_reference,
       r.transfer_reference AS refund_reference, e.status AS exception_status, UNIX_TIMESTAMP(e.received_at) AS received_epoch
     FROM payment_webhook_events e JOIN orders o ON o.id=e.order_id
     LEFT JOIN late_payment_refunds r ON r.webhook_event_id=e.id
     WHERE e.provider='sepay' AND (e.status IN ('already_paid','amount_mismatch','manual_review') OR (e.status='late_payment' AND o.status='cancelled')) AND e.transfer_amount>0
       AND NOT EXISTS (SELECT 1 FROM payment_webhook_events prior WHERE prior.provider=e.provider
         AND prior.transaction_reference=e.transaction_reference AND
         (prior.status='paid' OR (prior.status IN ('late_payment','already_paid','amount_mismatch') AND prior.id<e.id)))
     ORDER BY (r.webhook_event_id IS NULL) DESC, e.id DESC LIMIT 200`,
  );
  res.json(rows.map(({ received_epoch, ...row }) => ({ ...row, due_at: nextWorkingDay(new Date(Number(received_epoch) * 1000)).toISOString() })));
}));

router.post('/late-payments/:id/link-payment', asyncHandler(async (req, res) => {
  const id = positiveInt(req.params.id, 'event_id');
  const [[target]] = await pool.query(
    "SELECT order_id FROM payment_webhook_events WHERE id=? AND provider='sepay'", [id],
  );
  if (!target?.order_id) throw new AppError(404, 'Không tìm thấy giao dịch đối soát.');
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const [[order]] = await conn.query(
      'SELECT id,payment_status,payment_method,payment_ref,total FROM orders WHERE id=? FOR UPDATE', [target.order_id],
    );
    const [[event]] = await conn.query(
      "SELECT transaction_reference,transfer_amount,status FROM payment_webhook_events WHERE id=? AND order_id=? AND provider='sepay' FOR UPDATE",
      [id, target.order_id],
    );
    if (!event?.transaction_reference || !order || order.payment_method !== 'banking') throw new AppError(404, 'Không tìm thấy giao dịch đối soát.');
    const paymentRef = `SEPAY-${event.transaction_reference}`.slice(0, 60);
    if (event.status === 'paid' && paymentRef === order.payment_ref) {
      await conn.commit();
      return res.json({ ok: true });
    }
    if (event.status !== 'manual_review' || !['paid','refunded'].includes(order.payment_status) || !/^BANK-MANUAL-/.test(order.payment_ref || '')
      || Number(event.transfer_amount) !== Math.round(Number(order.total))) {
      throw new AppError(409, 'Chỉ liên kết được giao dịch đúng số tiền với đơn đã được xác nhận tiền thủ công.');
    }
    const [[recordedRefund]] = await conn.query(
      'SELECT webhook_event_id FROM late_payment_refunds WHERE incoming_reference=?', [event.transaction_reference],
    );
    if (recordedRefund) throw new AppError(409, 'Giao dịch này đã được ghi nhận hoàn tiền.');
    await conn.query("INSERT INTO bank_receipt_references(provider,transaction_reference,order_id) VALUES ('sepay',?,?)",
      [event.transaction_reference, order.id]);
    await conn.query('UPDATE orders SET payment_ref=? WHERE id=?', [paymentRef, order.id]);
    await conn.query("UPDATE payment_webhook_events SET status='paid',processed_at=UTC_TIMESTAMP() WHERE id=?", [id]);
    await conn.query(
      `UPDATE payment_webhook_events SET status=IF(transaction_reference=?,'duplicate_reference','already_paid')
       WHERE order_id=? AND provider='sepay' AND status='manual_review'`, [event.transaction_reference, order.id],
    );
    await conn.commit();
    res.json({ ok: true });
  } catch (error) {
    await conn.rollback();
    if (error.code === 'ER_DUP_ENTRY') throw new AppError(409, 'Giao dịch đã được liên kết với một đơn hàng.');
    throw error;
  } finally {
    conn.release();
  }
}));

router.post('/late-payments/:id', asyncHandler(async (req, res) => {
  const id = positiveInt(req.params.id, 'event_id');
  const reference = typeof req.body?.reference === 'string' ? req.body.reference.trim() : '';
  if (!/^[\w./:-]{3,120}$/.test(reference)) throw new AppError(400, 'Mã giao dịch hoàn tiền không hợp lệ.');
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const [[event]] = await conn.query(
      `SELECT e.order_id, e.transaction_reference, e.transfer_amount, o.user_id
       FROM payment_webhook_events e JOIN orders o ON o.id=e.order_id
       WHERE e.id=? AND e.provider='sepay' AND (e.status IN ('already_paid','amount_mismatch') OR (e.status='late_payment' AND o.status='cancelled')) AND e.transfer_amount>0
         AND NOT EXISTS (SELECT 1 FROM payment_webhook_events prior WHERE prior.provider=e.provider
           AND prior.transaction_reference=e.transaction_reference AND
           (prior.status='paid' OR (prior.status IN ('late_payment','already_paid','amount_mismatch') AND prior.id<e.id)))
       FOR UPDATE`, [id],
    );
    if (!event?.transaction_reference) throw new AppError(404, 'Không tìm thấy khoản chuyển muộn đủ điều kiện.');
    const [[existing]] = await conn.query('SELECT transfer_reference FROM late_payment_refunds WHERE webhook_event_id=?', [id]);
    if (existing?.transfer_reference === reference) {
      await conn.commit();
      return res.json({ ok: true });
    }
    if (existing) throw new AppError(409, 'Khoản chuyển muộn đã được ghi nhận hoàn tiền.');
    await conn.query('INSERT INTO refund_transfer_references(reference) VALUES (?)', [reference]);
    const transactionId = await verifyOutgoingRefund(reference, event.transfer_amount, Number(event.order_id));
    await reserveVerifiedRefund(conn, transactionId);
    await conn.query('INSERT INTO late_payment_refunds(webhook_event_id, incoming_reference, transfer_reference, recorded_by, verified_transaction_id) VALUES (?,?,?,?,?)',
      [id, event.transaction_reference, reference, req.user.id, transactionId]);
    await notifyUser(conn, event.user_id, {
      type: 'order_refunded', orderId: event.order_id, title: `Đã hoàn khoản chuyển khoản của đơn #${event.order_id}`,
      message: `AgriSmart đã ghi nhận giao dịch hoàn tiền ${reference}.`,
    });
    await conn.commit();
    res.status(201).json({ ok: true });
  } catch (error) {
    await conn.rollback();
    if (error.code === 'ER_DUP_ENTRY') throw new AppError(409, 'Mã giao dịch hoàn tiền hoặc khoản chuyển đã được ghi nhận.');
    throw error;
  } finally {
    conn.release();
  }
}));

router.get('/cancelled-orders', asyncHandler(async (_req, res) => {
  const [orders] = await pool.query(
    `SELECT o.id, COALESCE(r.amount, ROUND(o.total)) AS total, o.payment_method, o.payment_status, o.cancellation_reason,
       DATE_FORMAT(o.cancellation_due_at, '%Y-%m-%dT%H:%i:%sZ') AS cancellation_due_at,
       r.transfer_reference, r.recorded_at
     FROM orders o LEFT JOIN cancelled_order_refunds r ON r.order_id = o.id
     WHERE o.status = 'cancelled' AND o.payment_method <> 'cod'
       AND (o.payment_status = 'paid' OR r.order_id IS NOT NULL)
     ORDER BY (r.order_id IS NULL) DESC, o.id DESC LIMIT 200`,
  );
  res.json(orders);
}));

router.post('/cancelled-orders/:id', asyncHandler(async (req, res) => {
  const id = positiveInt(req.params.id, 'order_id');
  const reference = typeof req.body?.reference === 'string' ? req.body.reference.trim() : '';
  if (!/^[\w./:-]{3,120}$/.test(reference)) throw new AppError(400, 'Mã giao dịch hoàn tiền không hợp lệ.');
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const [[order]] = await conn.query(
      'SELECT id, user_id, status, payment_status, payment_method, total FROM orders WHERE id = ? FOR UPDATE', [id],
    );
    if (!order) throw new AppError(404, 'Không tìm thấy đơn hàng.');
    const [[existing]] = await conn.query('SELECT transfer_reference FROM cancelled_order_refunds WHERE order_id = ?', [id]);
    if (existing?.transfer_reference === reference) {
      await conn.commit();
      return res.json({ payment_status: 'refunded' });
    }
    if (order.status !== 'cancelled' || order.payment_status !== 'paid' || order.payment_method === 'cod') {
      throw new AppError(409, 'Đơn này không còn khoản thanh toán online chờ hoàn.');
    }
    await conn.query('INSERT INTO refund_transfer_references(reference) VALUES (?)', [reference]);
    const paidAmount = Math.round(Number(order.total));
    const transactionId = await verifyOutgoingRefund(reference, paidAmount, id);
    await reserveVerifiedRefund(conn, transactionId);
    await conn.query('INSERT INTO cancelled_order_refunds(order_id, amount, transfer_reference, recorded_by, verified_transaction_id) VALUES (?,?,?,?,?)',
      [id, paidAmount, reference, req.user.id, transactionId]);
    await conn.query("UPDATE orders SET payment_status = 'refunded' WHERE id = ?", [id]);
    await notifyUser(conn, order.user_id, {
      type: 'order_refunded', title: `Đã hoàn tiền đơn #${id}`,
      message: `AgriSmart đã ghi nhận giao dịch hoàn tiền ${reference} cho đơn đã hủy.`, orderId: id,
    });
    await conn.commit();
    res.status(201).json({ payment_status: 'refunded' });
  } catch (error) {
    await conn.rollback();
    if (error.code === 'ER_DUP_ENTRY') throw new AppError(409, 'Mã giao dịch hoàn tiền đã được sử dụng.');
    throw error;
  } finally {
    conn.release();
  }
}));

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
    const transactionId = amount > 0 ? await verifyOutgoingRefund(reference, amount, Number(order.id)) : null;
    if (transactionId) await reserveVerifiedRefund(conn, transactionId);
    const refund = await recordRefund(conn, order, complaint, amounts, { amount, pointsRestored }, reference, req.user.id);
    if (transactionId) await conn.query('UPDATE order_item_refunds SET verified_transaction_id=? WHERE complaint_id=?', [transactionId, id]);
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
