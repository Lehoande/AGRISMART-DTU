const router = require('express').Router();
const jwt = require('jsonwebtoken');
const { createHmac } = require('node:crypto');
const pool = require('../db');
const AppError = require('../lib/AppError');
const asyncHandler = require('../lib/asyncHandler');
const { positiveInt } = require('../lib/validate');
const { shippingConfig, ghnCall, packagePayload, previewHash, quoteDetails, pickupShifts } = require('../services/ghnShipping');

function quoteKey() {
  return createHmac('sha256', process.env.JWT_SECRET).update('agrismart-ghn-shipment-preview').digest();
}

function requireShop(sellerId) {
  const config = shippingConfig(sellerId);
  if (!config) throw new AppError(503, 'Gian hàng chưa được cấu hình tạo vận đơn GHN.');
  return config;
}

async function readOrder(db, orderId, sellerId, lock = false) {
  const [[order]] = await db.query(
    `SELECT o.*, s.tracking_number, s.ghn_client_code
     FROM orders o LEFT JOIN seller_shipments s ON s.order_id = o.id AND s.seller_id = ?
     WHERE o.id = ? AND EXISTS (
       SELECT 1 FROM order_items oi JOIN products p ON p.id = oi.product_id
       WHERE oi.order_id = o.id AND p.seller_id = ?
     )${lock ? ' FOR UPDATE' : ''}`, [sellerId, orderId, sellerId],
  );
  if (!order) throw new AppError(404, 'Không tìm thấy đơn bán.');
  return order;
}

async function readPackage(db, order, sellerId, config, input) {
  if (!['confirmed', 'shipping'].includes(order.status) || order.tracking_number) {
    throw new AppError(409, 'Chỉ tạo vận đơn cho đơn đã xác nhận và chưa có mã vận đơn.');
  }
  const [lines] = await db.query(
    `SELECT oi.product_name, oi.product_id, oi.quantity, oi.unit_price, p.seller_id FROM order_items oi
     JOIN products p ON p.id = oi.product_id WHERE oi.order_id = ? ORDER BY oi.id`, [order.id],
  );
  if (order.payment_method === 'cod' && order.payment_status === 'unpaid' &&
      lines.some(line => Number(line.seller_id) !== Number(sellerId))) {
    const [[manual]] = await db.query(
      'SELECT seller_id FROM seller_shipments WHERE order_id=? AND tracking_number IS NOT NULL AND ghn_client_code IS NULL LIMIT 1',
      [order.id],
    );
    if (manual) throw new AppError(409, 'Đơn COD đã có kiện nhập vận đơn thủ công. Cần đối soát trước khi chia tiền thu hộ GHN.');
  }
  return packagePayload(order, lines, sellerId, config, input);
}

router.get('/ghn/pickup-shifts', asyncHandler(async (req, res) => {
  res.json(await pickupShifts(requireShop(req.user.id)));
}));

router.post('/orders/:id/ghn/preview', asyncHandler(async (req, res) => {
  const id = positiveInt(req.params.id, 'order_id');
  const sellerId = req.user.id;
  const config = requireShop(sellerId);
  const order = await readOrder(pool, id, sellerId);
  const payload = await readPackage(pool, order, sellerId, config, req.body);
  const quote = quoteDetails(await ghnCall(config, 'shipping-order/preview', payload));
  const quoteToken = jwt.sign(
    { fingerprint: previewHash(config, payload), fee: quote.fee }, quoteKey(),
    { audience: 'ghn-shipment-preview', expiresIn: '10m', subject: String(sellerId) },
  );
  res.json({ ...quote, quoteToken, cod: payload.cod_amount, environment: config.environment });
}));

router.post('/orders/:id/ghn/create', asyncHandler(async (req, res) => {
  const id = positiveInt(req.params.id, 'order_id');
  const sellerId = req.user.id;
  const config = requireShop(sellerId);
  if (req.body.confirm !== true) throw new AppError(400, 'Cần xác nhận phí và yêu cầu tạo vận đơn.');
  let quote;
  try {
    quote = jwt.verify(req.body.quote_token, quoteKey(), {
      algorithms: ['HS256'], audience: 'ghn-shipment-preview', subject: String(sellerId),
    });
  } catch {
    throw new AppError(409, 'Báo phí hết hạn hoặc không hợp lệ. Hãy xem trước lại.');
  }
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const order = await readOrder(conn, id, sellerId, true);
    if (order.ghn_client_code && order.tracking_number) {
      await conn.commit();
      return res.json({ tracking_number: order.tracking_number });
    }
    const payload = await readPackage(conn, order, sellerId, config, req.body);
    if (quote.fingerprint !== previewHash(config, payload)) throw new AppError(409, 'Thông tin kiện đã đổi. Hãy xem trước lại.');
    const shift = payload.pick_shift
      ? (await pickupShifts(config)).find(option => option.id === payload.pick_shift[0])
      : null;
    if (payload.pick_shift && !shift) throw new AppError(409, 'Ca lấy hàng đã thay đổi. Hãy chọn lại.');
    const fresh = quoteDetails(await ghnCall(config, 'shipping-order/preview', payload));
    if (fresh.fee !== quote.fee) throw new AppError(409, 'Phí GHN đã thay đổi. Hãy xem trước và xác nhận lại.');
    const result = await ghnCall(config, 'shipping-order/create', payload);
    if (typeof result.order_code !== 'string' || !/^[a-z0-9]{4,32}$/i.test(result.order_code)) {
      throw new AppError(502, 'GHN chưa trả mã vận đơn hợp lệ. Hãy kiểm tra lại hoặc thử lại với cùng đơn.');
    }
    const actualFee = Number.isSafeInteger(result.total_fee) && result.total_fee >= 0 ? result.total_fee : null;
    const eta = typeof result.expected_delivery_time === 'string' && Date.parse(result.expected_delivery_time) > Date.UTC(2000, 0, 1)
      ? new Date(result.expected_delivery_time).toISOString().slice(0, 19).replace('T', ' ') : null;
    const status = 'ready_to_pick';
    await conn.query(
      `INSERT INTO seller_shipments
       (order_id, seller_id, packed_at, carrier, tracking_number, carrier_status, estimated_delivery_at,
        carrier_history, ghn_client_code, ghn_pickup_label, ghn_fee, ghn_cod_expected)
       VALUES (?, ?, NOW(), 'GHN', ?, ?, ?, ?, ?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE packed_at = COALESCE(packed_at, NOW()), carrier = VALUES(carrier),
         tracking_number = VALUES(tracking_number), carrier_status = VALUES(carrier_status),
         carrier_history = VALUES(carrier_history), estimated_delivery_at = VALUES(estimated_delivery_at),
         carrier_status_at = NULL, carrier_synced_at = NULL, carrier_last_attempt_at = NULL, carrier_next_sync_at = NULL,
         ghn_client_code = VALUES(ghn_client_code), ghn_pickup_label = VALUES(ghn_pickup_label), ghn_fee = VALUES(ghn_fee),
         ghn_cod_expected = VALUES(ghn_cod_expected)`,
      [id, sellerId, result.order_code, status, eta, JSON.stringify([{ status, at: new Date().toISOString() }]),
        payload.client_order_code, shift?.title ?? null, actualFee, payload.cod_amount],
    );
    await conn.commit();
    res.status(201).json({ tracking_number: result.order_code, fee: actualFee });
  } catch (error) {
    await conn.rollback();
    throw error;
  } finally {
    conn.release();
  }
}));

module.exports = router;
