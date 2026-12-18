const router = require('express').Router();
const pool = require('../db');
const { auth, allowRoles, BUYER_ROLES, requireApprovedSeller } = require('../middleware');
const AppError = require('../lib/AppError');
const asyncHandler = require('../lib/asyncHandler');
const { positiveInt } = require('../lib/validate');
const { STATUSES } = require('../services/orderStatus');
const { serializeTracking } = require('../services/ghnTracking');
const orderService = require('../services/orderService');

const STAFF = ['staff', 'manager', 'admin'];
router.use(auth());

// POST /api/orders  (alias: /api/orders/checkout)
// body: { shipping_name, shipping_phone, shipping_address, shipping_ward?, shipping_district?, shipping_province?, payment_method?: 'cod'|'banking' }
const checkoutHandler = asyncHandler(async (req, res) => {
  const { shipping_name, shipping_phone, shipping_address, shipping_street_address, shipping_ward, shipping_district, shipping_province, payment_method = 'cod', promo_code = null } = req.body;
  if (!shipping_name || !shipping_phone || !shipping_address) throw new AppError(400, 'Shipping details required');
  if (String(shipping_name).trim().length < 2) throw new AppError(400, 'Tên người nhận không hợp lệ');
  if (!/^[+\d][\d\s.-]{7,14}$/.test(String(shipping_phone))) throw new AppError(400, 'Số điện thoại không hợp lệ');
  if (String(shipping_address).trim().length < 5) throw new AppError(400, 'Địa chỉ giao hàng không hợp lệ');
  if (!['cod', 'banking', 'vnpay', 'momo'].includes(payment_method)) throw new AppError(400, "Phương thức thanh toán chưa được hỗ trợ.");
  const idempotencyKey = String(req.get('Idempotency-Key') || '').trim();
  if (idempotencyKey && !/^[0-9a-f-]{36}$/i.test(idempotencyKey)) throw new AppError(400, 'Idempotency-Key không hợp lệ');

  const pointsUsed = req.body.points_used ?? 0;
  if (!Number.isSafeInteger(pointsUsed) || pointsUsed < 0 || pointsUsed > 2147483647) {
    throw new AppError(400, 'Số điểm sử dụng không hợp lệ.');
  }
  if (pointsUsed && (!BUYER_ROLES.includes(req.user.role) || !idempotencyKey)) {
    throw new AppError(400, 'Điểm chỉ dùng được trong đơn mua có mã yêu cầu.');
  }

  let items;
  if (req.body.items !== undefined) {
    if (!idempotencyKey) throw new AppError(400, 'Cần mã yêu cầu đặt hàng.');
    if (!Array.isArray(req.body.items) || !req.body.items.length || req.body.items.length > 100) {
      throw new AppError(400, 'Chọn từ 1 đến 100 sản phẩm.');
    }
    if (payment_method === 'banking' && !['BANK_NAME', 'BANK_BIN', 'BANK_ACCOUNT_NO', 'BANK_ACCOUNT_NAME'].every(key => process.env[key])) {
      throw new AppError(400, 'Chuyển khoản ngân hàng hiện chưa sẵn sàng.');
    }
    items = req.body.items.map(item => ({
      product_id: positiveInt(item?.product_id, 'product_id'),
      quantity: positiveInt(item?.quantity, 'quantity'),
    }));
    if (new Set(items.map(item => item.product_id)).size !== items.length) {
      throw new AppError(400, 'Danh sách đặt hàng có sản phẩm trùng lặp.');
    }
  }

  const order = await orderService.checkout(req.user.id, {
    shipping_name: String(shipping_name).trim(), shipping_phone: String(shipping_phone).trim(),
    shipping_address: String(shipping_address).trim(),
    shipping_street_address: shipping_street_address ? String(shipping_street_address).trim() : null,
    shipping_ward: shipping_ward ? String(shipping_ward).trim() : null,
    shipping_district: shipping_district ? String(shipping_district).trim() : null,
    shipping_province: shipping_province ? String(shipping_province).trim() : null,
    items, payment_method, points_used: pointsUsed, promo_code: promo_code ? String(promo_code).trim().toUpperCase() : null,
  }, idempotencyKey || null);
  res.status(201).json(order);
});
router.post('/', allowRoles(...BUYER_ROLES), checkoutHandler);
router.post('/checkout', allowRoles(...BUYER_ROLES), checkoutHandler);

function sellerOrderSummary(order) {
  const { id, status, payment_method, payment_status, created_at, shipping_name, shipping_phone,
    shipping_address, shipping_ward, shipping_district, shipping_province, customer_name, items } = order;
  const total = items.reduce((sum, item) => sum + Number(item.unit_price) * Number(item.quantity), 0);
  return { id, status, payment_method, payment_status, created_at, shipping_name, shipping_phone,
    shipping_address, shipping_ward, shipping_district, shipping_province, customer_name, total, items };
}

// GET /api/orders?status=&limit=&page=  (khách: đơn của mình; staff/manager/admin: tất cả) - giữ dạng mảng + items
router.get('/', asyncHandler(async (req, res) => {
  const where = [];
  const params = [];
  const sellerView = req.user.role === 'seller' && req.query.view !== 'buyer';
  if (req.query.view === 'buyer') {
    if (!['customer', 'seller'].includes(req.user.role)) throw new AppError(403, 'Tài khoản này không có quyền xem đơn mua');
    where.push("o.user_id = ? AND o.order_source <> 'seller_manual'"); params.push(req.user.id);
  } else if (req.user.role === 'seller') {
    where.push('EXISTS (SELECT 1 FROM order_items soi JOIN products sp ON sp.id = soi.product_id WHERE soi.order_id = o.id AND sp.seller_id = ?)');
    params.push(req.user.id);
  } else if (!STAFF.includes(req.user.role)) { where.push('o.user_id = ?'); params.push(req.user.id); }
  if (req.query.status) {
    if (!STATUSES.includes(req.query.status)) throw new AppError(400, 'status không hợp lệ');
    where.push('o.status = ?'); params.push(req.query.status);
  }
  const limit = Math.min(Number(req.query.limit) || 200, 500);
  const offset = (Math.max(Number(req.query.page) || 1, 1) - 1) * limit;
  const [orders] = await pool.query(
    `SELECT o.*, u.name customer_name FROM orders o JOIN users u ON u.id = o.user_id
     ${where.length ? `WHERE ${where.join(' AND ')}` : ''} ORDER BY o.created_at DESC, o.id DESC LIMIT ? OFFSET ?`,
    [...params, limit, offset]);
  if (orders.length) {
    const ids = orders.map(order => order.id);
    const [items] = await pool.query(
      `SELECT oi.id AS order_item_id, oi.order_id, oi.product_id, oi.product_name, oi.unit_price, oi.quantity, p.image_url,
              p.seller_id, sp.farm_name AS seller_name
       FROM order_items oi LEFT JOIN products p ON p.id = oi.product_id
       LEFT JOIN seller_profiles sp ON sp.user_id = p.seller_id WHERE oi.order_id IN (?)
       ${sellerView ? 'AND p.seller_id = ?' : ''}`, sellerView ? [ids, req.user.id] : [ids]);
    const [allocations] = items.length ? await pool.query(
      `SELECT ob.order_item_id, b.batch_code, b.harvest_date, b.expiry_date, ob.quantity
       FROM order_item_batches ob JOIN product_batches b ON b.id = ob.batch_id
       WHERE ob.order_item_id IN (?) ORDER BY b.expiry_date IS NULL, b.expiry_date, b.harvest_date, b.id`,
      [items.map(item => item.order_item_id)],
    ) : [[]];
    const batchesByItem = new Map();
    for (const allocation of allocations) {
      const group = batchesByItem.get(allocation.order_item_id) || [];
      group.push({ batch_code: allocation.batch_code, harvest_date: allocation.harvest_date, expiry_date: allocation.expiry_date, quantity: allocation.quantity });
      batchesByItem.set(allocation.order_item_id, group);
    }
    for (const order of orders) order.items = items.filter(item => item.order_id === order.id).map(({ order_id, order_item_id, ...item }) => ({
      ...item, batches: batchesByItem.get(order_item_id) || [],
    }));
  }
  res.json(sellerView ? orders.map(sellerOrderSummary) : orders);
}));

router.get('/:id/shipments', asyncHandler(async (req, res) => {
  const orderId = positiveInt(req.params.id, 'order_id');
  const [[owned]] = await pool.query('SELECT id FROM orders WHERE id = ? AND user_id = ?', [orderId, req.user.id]);
  if (!owned) throw new AppError(404, 'Không tìm thấy đơn hàng.');
  const [rows] = await pool.query(
    `SELECT u.name AS seller_name, ss.packed_at, ss.carrier, ss.tracking_number, ss.carrier_status, ss.carrier_history,
            DATE_FORMAT(ss.estimated_delivery_at, '%Y-%m-%dT%H:%i:%sZ') AS estimated_delivery_at,
            DATE_FORMAT(ss.carrier_synced_at, '%Y-%m-%dT%H:%i:%sZ') AS carrier_synced_at
     FROM seller_shipments ss JOIN users u ON u.id=ss.seller_id WHERE ss.order_id = ? ORDER BY ss.seller_id`, [orderId],
  );
  res.json(rows.map(serializeTracking));
}));

// GET /api/orders/:id  (kèm items + lịch sử trạng thái)
router.get('/:id', asyncHandler(async (req, res) => {
  const order = await orderService.getOrderDetail(positiveInt(req.params.id, 'id'));
  if (!STAFF.includes(req.user.role) && order.user_id !== req.user.id) {
    if (req.user.role !== 'seller') throw new AppError(403, 'Không phải đơn hàng của bạn');
    const [items] = await pool.query(
      'SELECT oi.product_id, oi.product_name, oi.unit_price, oi.quantity, oi.unit_price * oi.quantity AS line_total FROM order_items oi JOIN products p ON p.id = oi.product_id WHERE oi.order_id = ? AND p.seller_id = ?',
      [order.id, req.user.id],
    );
    if (!items.length) throw new AppError(403, 'Không phải đơn hàng của bạn');
    return res.json({ ...sellerOrderSummary({ ...order, items }), history: order.history.map(({ to_status, created_at }) => ({ to_status, created_at })) });
  }
  if (Number(order.user_id) === Number(req.user.id) && order.status === 'shipping') {
    const [deliveryOrigins] = await pool.query(
      `SELECT DISTINCT sp.user_id AS id, sp.farm_name AS name, TRIM(sp.farm_address) AS address
       FROM order_items oi JOIN products p ON p.id = oi.product_id
       JOIN seller_profiles sp ON sp.user_id = p.seller_id
       WHERE oi.order_id = ? AND NULLIF(TRIM(sp.farm_address), '') IS NOT NULL
       ORDER BY sp.user_id`, [order.id],
    );
    return res.json({ ...order, delivery_origins: deliveryOrigins });
  }
  res.json(order);
}));

// PATCH /api/orders/:id/status { status }  (staff/manager/admin) - chỉ cho phép chuyển trạng thái hợp lệ
router.get('/:id/cod-reconciliation', allowRoles('admin'), asyncHandler(async (req, res) => {
  const id = positiveInt(req.params.id, 'order_id');
  const [rows] = await pool.query(
    `SELECT ss.seller_id, u.name AS seller_name, ss.tracking_number, ss.carrier_status,
       ss.ghn_cod_expected, ss.ghn_cod_confirmed_at
     FROM seller_shipments ss JOIN orders o ON o.id=ss.order_id JOIN users u ON u.id=ss.seller_id
     WHERE o.id=? AND o.payment_method='cod' AND ss.ghn_client_code IS NOT NULL ORDER BY ss.seller_id`, [id],
  );
  res.json(rows);
}));

router.post('/:id/cod-reconciliation/:sellerId', allowRoles('admin'), asyncHandler(async (req, res) => {
  const id = positiveInt(req.params.id, 'order_id');
  const sellerId = positiveInt(req.params.sellerId, 'seller_id');
  const amount = req.body?.amount;
  if (!Number.isSafeInteger(amount) || amount < 0) throw new AppError(400, 'Số tiền COD phải là số đồng không âm.');
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const [[order]] = await conn.query('SELECT payment_method, status FROM orders WHERE id=? FOR UPDATE', [id]);
    if (!order || order.payment_method !== 'cod' || order.status === 'cancelled') throw new AppError(409, 'Đơn COD không đủ điều kiện đối soát.');
    const [[shipment]] = await conn.query(
      'SELECT carrier_status, ghn_cod_expected FROM seller_shipments WHERE order_id=? AND seller_id=? AND ghn_client_code IS NOT NULL FOR UPDATE',
      [id, sellerId],
    );
    if (!shipment || shipment.carrier_status !== 'delivered' || shipment.ghn_cod_expected == null || Number(shipment.ghn_cod_expected) !== amount) {
      throw new AppError(409, 'Kiện cần có trạng thái đã giao từ GHN và số thu hộ khớp với số đã gửi.');
    }
    await conn.query(
      'UPDATE seller_shipments SET ghn_cod_received=?, ghn_cod_confirmed_by=COALESCE(ghn_cod_confirmed_by,?), ghn_cod_confirmed_at=COALESCE(ghn_cod_confirmed_at,UTC_TIMESTAMP()) WHERE order_id=? AND seller_id=?',
      [amount, req.user.id, id, sellerId],
    );
    await conn.commit();
    res.json({ ok: true });
  } catch (error) {
    await conn.rollback();
    throw error;
  } finally {
    conn.release();
  }
}));

router.patch('/:id/status', allowRoles('seller'), requireApprovedSeller, asyncHandler(async (req, res) => {
  const { status } = req.body;
  if (!STATUSES.includes(status)) throw new AppError(400, 'Invalid status');
  const reason = typeof req.body.reason === 'string' ? req.body.reason.trim() : null;
  res.json(await orderService.updateStatus(positiveInt(req.params.id, 'id'), status, req.user, reason));
}));

// PATCH /api/orders/:id/cancel  (khách huỷ đơn pending của mình)
router.patch('/:id/cancel', allowRoles(...BUYER_ROLES), asyncHandler(async (req, res) => {
  const reason = req.body?.reason;
  if (typeof reason !== 'string' || !reason.trim() || reason.trim().length > 500) {
    throw new AppError(400, 'Lý do hủy đơn phải có từ 1 đến 500 ký tự.');
  }
  res.json(await orderService.updateStatus(positiveInt(req.params.id, 'id'), 'cancelled', req.user, reason?.trim()));
}));

module.exports = router;
