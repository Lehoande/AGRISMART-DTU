const { randomUUID } = require('node:crypto');
const QRCode = require('qrcode');
const router = require('express').Router();
const { raw } = require('express');
const pool = require('../db');
const { auth, allowRoles, requireApprovedSeller } = require('../middleware');
const AppError = require('../lib/AppError');
const asyncHandler = require('../lib/asyncHandler');
const { positiveInt } = require('../lib/validate');
const { configuredShops, isGhn, synchronizeGhn, serializeTracking } = require('../services/ghnTracking');
const { shippingConfig } = require('../services/ghnShipping');
const { settlementList } = require('../services/sellerSettlement');
const { parseOptionalJpeg } = require('../lib/jpeg');
const { parseCertificateDataUrl } = require('../lib/certificateFile');
const { saveProductVideo, removeProductVideoFiles } = require('../lib/videoFile');

router.use(auth(), allowRoles('seller'));
router.use((req, res, next) => {
  const profileSetup = req.path === '/profile' || req.path.startsWith('/food-safety-certificate');
  if (profileSetup || ['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();
  return requireApprovedSeller(req, res, next);
});
router.use(require('./sellerGhn'));

router.get('/products', asyncHandler(async (req, res) => {
  const [rows] = await pool.query(
    `SELECT p.*, c.name category_name, c.slug category_slug,
       (SELECT COUNT(*) FROM product_photos ph WHERE ph.product_id = p.id) AS photo_count
     FROM products p
     LEFT JOIN categories c ON c.id = p.category_id
     WHERE p.seller_id = ? ORDER BY p.created_at DESC`, [req.user.id]);
  res.json(rows);
}));

function variantValues(body) {
  const label = typeof body.label === 'string' ? body.label.trim() : '';
  const unit = typeof body.unit === 'string' ? body.unit.trim() : '';
  const price = Number(body.price);
  const stock = Number(body.stock);
  if (label.length < 2 || label.length > 80 || !unit || unit.length > 40 || !Number.isFinite(price)
      || price <= 0 || price > 9999999999.99 || !Number.isInteger(stock) || stock < 0 || stock > 2147483647
      || body.stock === '' || body.stock == null) {
    throw new AppError(400, 'Nhập tên quy cách, đơn vị, giá và tồn kho hợp lệ.');
  }
  return { label, unit, price, stock };
}

router.post('/products/:id/variants', asyncHandler(async (req, res) => {
  const id = positiveInt(req.params.id, 'product_id');
  const { label, unit, price, stock } = variantValues(req.body);
  const key = randomUUID();
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const [[parent]] = await conn.query(
      `SELECT p.id, p.name FROM products p JOIN seller_profiles sp ON sp.user_id = p.seller_id AND sp.status = 'approved'
       WHERE p.id = ? AND p.seller_id = ? AND p.variant_parent_id IS NULL AND p.is_active = 1 FOR UPDATE`, [id, req.user.id],
    );
    if (!parent) throw new AppError(404, 'Không tìm thấy sản phẩm đang bán của gian hàng.');
    const [[{ total }]] = await conn.query(
      'SELECT COUNT(*) AS total FROM products WHERE variant_parent_id = ? AND is_active = 1', [id],
    );
    if (Number(total) >= 12) throw new AppError(409, 'Sản phẩm có thể có tối đa 12 quy cách bổ sung.');
    const [[duplicate]] = await conn.query(
      'SELECT id FROM products WHERE variant_parent_id = ? AND variant_label = ? AND is_active = 1 LIMIT 1', [id, label],
    );
    if (duplicate) throw new AppError(409, 'Tên quy cách đã được dùng cho sản phẩm này.');
    const name = parent.name.slice(0, 177 - label.length) + ' · ' + label;
    const [inserted] = await conn.query(
      `INSERT INTO products
        (category_id,name,slug,description,price,unit,stock,origin,farmer_name,image_url,traceability_code,
         seller_id,certification,region,harvest_date,storage_condition,variant_parent_id,variant_label)
       SELECT category_id, ?, ?, description, ?, ?, ?, origin, farmer_name, image_url, ?,
         seller_id, certification, region, harvest_date, storage_condition, id, ?
       FROM products WHERE id = ?`, [name, 'variant-' + key, price, unit, stock, 'AGR-' + key, label, id],
    );
    await conn.commit();
    res.status(201).json({ id: inserted.insertId });
  } catch (error) {
    await conn.rollback();
    throw error;
  } finally {
    conn.release();
  }
}));

router.get('/products/:id/trace-label', asyncHandler(async (req, res) => {
  const productId = positiveInt(req.params.id, 'product_id');
  const [[product]] = await pool.query(
    'SELECT name, traceability_code FROM products WHERE id = ? AND seller_id = ? AND is_active = 1',
    [productId, req.user.id],
  );
  const code = product?.traceability_code?.trim();
  if (!code) throw new AppError(404, 'Sản phẩm chưa có mã truy xuất hoặc đang bị ẩn.');
  const image = await QRCode.toDataURL(code, { width: 480, margin: 4 });
  res.json({ name: product.name, code, image });
}));

router.get('/orders', asyncHandler(async (req, res) => {
  const sellerId = req.user.id;
  const [orders] = await pool.query(
    `SELECT o.id, o.status, o.payment_method, o.payment_status, o.created_at, o.order_source, o.created_by_seller_id, o.shipping_fee, o.total,
       NOT EXISTS (
         SELECT 1 FROM order_items other_item JOIN products other_product ON other_product.id = other_item.product_id
         WHERE other_item.order_id = o.id AND NOT (other_product.seller_id <=> ?)
       ) AS can_update_order_status,
       o.shipping_name, o.shipping_phone, o.shipping_address, o.shipping_ward, o.shipping_district, o.shipping_province, ss.ghn_client_code, ss.ghn_fee, ss.ghn_pickup_label, ss.packed_at, ss.carrier, ss.tracking_number, ss.carrier_status, ss.carrier_history,
       ss.ghn_cod_expected, ss.ghn_cod_received, ss.ghn_cod_confirmed_at,
       DATE_FORMAT(ss.estimated_delivery_at, '%Y-%m-%dT%H:%i:%sZ') AS estimated_delivery_at,
       DATE_FORMAT(ss.carrier_synced_at, '%Y-%m-%dT%H:%i:%sZ') AS carrier_synced_at
     FROM orders o LEFT JOIN seller_shipments ss ON ss.order_id = o.id AND ss.seller_id = ?
     WHERE EXISTS (
       SELECT 1 FROM order_items oi JOIN products p ON p.id = oi.product_id
       WHERE oi.order_id = o.id AND p.seller_id = ?
     ) ORDER BY o.created_at DESC, o.id DESC LIMIT 100`, [sellerId, sellerId, sellerId],
  );
  if (!orders.length) return res.json([]);
  const [items] = await pool.query(
    `SELECT oi.order_id, oi.product_id, oi.product_name, oi.quantity, oi.unit_price
     FROM order_items oi JOIN products p ON p.id = oi.product_id
     WHERE p.seller_id = ? AND oi.order_id IN (?) ORDER BY oi.id`,
    [sellerId, orders.map(order => order.id)],
  );
  const itemsByOrder = new Map();
  for (const item of items) {
    const group = itemsByOrder.get(item.order_id) || [];
    group.push({ product_id: item.product_id, product_name: item.product_name, quantity: item.quantity, unit_price: item.unit_price });
    itemsByOrder.set(item.order_id, group);
  }
  const ghnConnected = !!configuredShops()[sellerId];
  const ghnCanCreate = !!shippingConfig(sellerId);
  return res.json(orders.map(order => {
    const ownItems = itemsByOrder.get(order.id) || [];
    const sellerSubtotal = ownItems.reduce((total, item) => total + Number(item.unit_price) * item.quantity, 0);
    const { total, shipping_fee, ...sellerOrder } = order;
    return { ...serializeTracking(sellerOrder), ghn_connected: ghnConnected, ghn_can_create: ghnCanCreate, items: ownItems, seller_subtotal: sellerSubtotal };
  }));
}));

router.post('/orders', asyncHandler(async (req, res) => {
  const sellerId = req.user.id;
  const shippingName = typeof req.body.shipping_name === 'string' ? req.body.shipping_name.trim() : '';
  const shippingPhone = typeof req.body.shipping_phone === 'string' ? req.body.shipping_phone.trim() : '';
  const shippingAddress = typeof req.body.shipping_address === 'string' ? req.body.shipping_address.trim() : '';
  const paymentMethod = req.body.payment_method === 'banking' ? 'banking' : 'cod';
  const initialStatus = req.body.status === 'pending' ? 'pending' : 'confirmed';
  const shippingFee = Number(req.body.shipping_fee ?? 0);
  const rawItems = Array.isArray(req.body.items) ? req.body.items : [];

  if (shippingName.length < 2) throw new AppError(400, 'Tên người nhận không hợp lệ.');
  if (!/^[+\d][\d\s.-]{7,14}$/.test(shippingPhone)) throw new AppError(400, 'Số điện thoại không hợp lệ.');
  if (shippingAddress.length < 5) throw new AppError(400, 'Địa chỉ giao hàng không hợp lệ.');
  if (!Number.isFinite(shippingFee) || shippingFee < 0 || shippingFee > 10000000) {
    throw new AppError(400, 'Phí vận chuyển không hợp lệ.');
  }
  if (!rawItems.length || rawItems.length > 50) {
    throw new AppError(400, 'Vui lòng chọn ít nhất 1 sản phẩm.');
  }

  const parsedItems = rawItems.map(item => ({
    product_id: positiveInt(item?.product_id, 'product_id'),
    quantity: positiveInt(item?.quantity, 'quantity'),
  }));
  if (new Set(parsedItems.map(i => i.product_id)).size !== parsedItems.length) {
    throw new AppError(400, 'Danh sách sản phẩm bị trùng lặp.');
  }

  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const ids = parsedItems.map(i => i.product_id).sort((a, b) => a - b);
    const [products] = await conn.query(
      'SELECT id, name, price, stock, is_active FROM products WHERE id IN (?) AND seller_id = ? FOR UPDATE',
      [ids, sellerId],
    );
    const byId = new Map(products.map(p => [p.id, p]));

    let subtotal = 0;
    const lines = parsedItems.map(item => {
      const p = byId.get(item.product_id);
      if (!p || !p.is_active) throw new AppError(404, `Sản phẩm #${item.product_id} không tồn tại hoặc đang ẩn.`);
      if (p.stock < item.quantity) throw new AppError(409, `Sản phẩm "${p.name}" chỉ còn ${p.stock} trong kho.`);
      subtotal += Number(p.price) * item.quantity;
      return { product: p, quantity: item.quantity };
    });

    for (const line of lines) {
      await conn.query('UPDATE products SET stock = stock - ? WHERE id = ? AND stock >= ?', [line.quantity, line.product.id, line.quantity]);
    }

    const total = subtotal + Math.round(shippingFee);
    const [orderRes] = await conn.query(
      `INSERT INTO orders (user_id, total, shipping_fee, status, shipping_name, shipping_phone, shipping_address, payment_method, payment_status, order_source, created_by_seller_id)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'unpaid', 'seller_manual', ?)`,
      [sellerId, total, Math.round(shippingFee), initialStatus, shippingName, shippingPhone, shippingAddress, paymentMethod, sellerId],
    );
    const orderId = orderRes.insertId;

    await conn.query(
      'INSERT INTO order_items (order_id, product_id, product_name, unit_price, quantity) VALUES ?',
      [lines.map(l => [orderId, l.product.id, l.product.name, l.product.price, l.quantity])],
    );
    await conn.query(
      'INSERT INTO inventory_logs (product_id, change_qty, stock_after, reason, user_id) VALUES ?',
      [lines.map(l => [l.product.id, -l.quantity, l.product.stock - l.quantity, `Đơn bán thủ công #${orderId}`, sellerId])],
    );
    await conn.query(
      'INSERT INTO order_status_history (order_id, from_status, to_status, changed_by) VALUES (?, ?, ?, ?)',
      [orderId, null, initialStatus, sellerId],
    );

    await conn.commit();
    res.status(201).json({ id: orderId, total, status: initialStatus, order_source: 'seller_manual' });
  } catch (error) {
    await conn.rollback();
    throw error;
  } finally {
    conn.release();
  }
}));

router.put('/products/:id/photos', asyncHandler(async (req, res) => {
  const productId = positiveInt(req.params.id, 'product_id');
  const images = req.body.images;
  if (!Array.isArray(images) || !images.length || images.length > 5) throw new AppError(400, 'Chọn từ 1 đến 5 ảnh.');
  const photos = images.map(image => {
    const parsed = parseOptionalJpeg(image);
    if (!parsed) throw new AppError(400, 'Ảnh không hợp lệ.');
    return Buffer.from(parsed.data, 'base64');
  });
  if (photos.reduce((sum, bytes) => sum + bytes.length, 0) > 8 * 1024 * 1024) {
    throw new AppError(413, 'Tổng dung lượng ảnh tối đa 8 MB.');
  }
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const [[product]] = await conn.query('SELECT id FROM products WHERE id = ? AND seller_id = ? FOR UPDATE', [productId, req.user.id]);
    if (!product) throw new AppError(404, 'Không tìm thấy sản phẩm.');
    await conn.query('DELETE FROM product_photos WHERE product_id = ?', [productId]);
    await conn.query('INSERT INTO product_photos(product_id, position, jpeg) VALUES ?',
      [photos.map((bytes, index) => [productId, index + 1, bytes])]);
    await conn.commit();
    res.json({ photo_count: photos.length });
  } catch (error) {
    await conn.rollback();
    throw error;
  } finally {
    conn.release();
  }
}));

const readProductVideo = raw({ type: 'video/mp4', limit: '10mb' });
router.put('/products/:id/video', (req, res, next) => {
  if (!req.is('video/mp4')) return next('route');
  readProductVideo(req, res, error => next(error?.type === 'entity.too.large'
    ? new AppError(413, 'Video tối đa 10 MB.') : error));
}, asyncHandler(async (req, res) => {
  const id = positiveInt(req.params.id, 'product_id');
  const video = req.body;
  if (!Buffer.isBuffer(video) || video.length < 16 || video.toString('ascii', 4, 8) !== 'ftyp'
    || /^(qt  |heic|heix|mif1|avif)$/.test(video.toString('ascii', 8, 12))) {
    throw new AppError(400, 'Chọn tệp video MP4 hợp lệ, tối đa 10 MB.');
  }
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const [[product]] = await conn.query('SELECT id FROM products WHERE id = ? AND seller_id = ? FOR UPDATE', [id, req.user.id]);
    if (!product) throw new AppError(404, 'Không tìm thấy sản phẩm.');
    await conn.query('INSERT INTO product_videos (product_id, mp4) VALUES (?, ?) ON DUPLICATE KEY UPDATE mp4 = VALUES(mp4)', [id, video]);
    const url = `/products/${id}/video`;
    await conn.query('UPDATE products SET video_url = ? WHERE id = ?', [url, id]);
    await conn.commit();
    res.json({ video_url: url });
  } catch (error) {
    await conn.rollback();
    throw error;
  } finally {
    conn.release();
  }
}));

router.put('/products/:id/video', asyncHandler(async (req, res) => {
  const productId = positiveInt(req.params.id, 'product_id');
  const [[product]] = await pool.query('SELECT id FROM products WHERE id = ? AND seller_id = ?', [productId, req.user.id]);
  if (!product) throw new AppError(404, 'Không tìm thấy sản phẩm.');
  const saved = await saveProductVideo(productId, req.body.video_data);
  const videoUrl = `/api/products/${productId}/video`;
  await pool.query('UPDATE products SET video_url = ? WHERE id = ?', [videoUrl, productId]);
  res.json({ video_url: videoUrl, mime_type: saved.mimeType, size: saved.size });
}));

router.delete('/products/:id/video', asyncHandler(async (req, res) => {
  const productId = positiveInt(req.params.id, 'product_id');
  const [[product]] = await pool.query('SELECT id FROM products WHERE id = ? AND seller_id = ?', [productId, req.user.id]);
  if (!product) throw new AppError(404, 'Không tìm thấy sản phẩm.');
  await removeProductVideoFiles(productId);
  await pool.query('UPDATE products SET video_url = NULL WHERE id = ?', [productId]);
  res.json({ message: 'Đã xóa video sản phẩm.' });
}));

router.post('/orders/:id/sync-shipment', asyncHandler(async (req, res) => {
  const id = positiveInt(req.params.id, 'order_id');
  res.json(await synchronizeGhn(id, req.user.id, true));
}));

router.patch('/orders/:id/fulfillment', asyncHandler(async (req, res) => {
  const id = positiveInt(req.params.id, 'order_id');
  const requestedCarrier = typeof req.body.carrier === 'string' ? req.body.carrier.trim() : '';
  const carrier = isGhn(requestedCarrier) ? 'GHN' : requestedCarrier;
  const requestedTracking = typeof req.body.tracking_number === 'string' ? req.body.tracking_number.trim() : '';
  const tracking = carrier === 'GHN' ? requestedTracking.toUpperCase() : requestedTracking;
  if (carrier.length > 80 || tracking.length > 100 || Boolean(carrier) !== Boolean(tracking)) {
    throw new AppError(400, 'Nhập cả hãng vận chuyển và mã vận đơn hoặc để trống cả hai.');
  }
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const [[order]] = await conn.query(
      `SELECT o.status, o.payment_method, o.payment_status FROM orders o WHERE o.id = ? AND EXISTS (
         SELECT 1 FROM order_items oi JOIN products p ON p.id = oi.product_id
         WHERE oi.order_id = o.id AND p.seller_id = ?
       ) FOR UPDATE`, [id, req.user.id],
    );
    if (!order) throw new AppError(404, 'Không tìm thấy đơn của gian hàng.');
    if (!['confirmed', 'shipping'].includes(order.status)) throw new AppError(409, 'Đơn cần được xác nhận và chưa hoàn thành.');
    if (tracking && order.payment_method === 'cod' && order.payment_status === 'unpaid') {
      const [[automated]] = await conn.query(
        'SELECT seller_id FROM seller_shipments WHERE order_id=? AND seller_id<>? AND ghn_client_code IS NOT NULL LIMIT 1',
        [id, req.user.id],
      );
      if (automated) throw new AppError(409, 'Đơn COD đã chia tiền thu hộ qua GHN. Hãy tạo kiện này qua GHN.');
    }
    const [[linked]] = await conn.query(
      'SELECT ghn_client_code FROM seller_shipments WHERE order_id = ? AND seller_id = ? FOR UPDATE', [id, req.user.id],
    );
    if (linked?.ghn_client_code) throw new AppError(409, 'Kiện đã được tạo trên GHN. Quản lý vận đơn ở GHN.');
    await conn.query(
      `INSERT INTO seller_shipments(order_id, seller_id, packed_at, carrier, tracking_number)
       VALUES (?, ?, CURRENT_TIMESTAMP, ?, ?) ON DUPLICATE KEY UPDATE
       packed_at = COALESCE(packed_at, CURRENT_TIMESTAMP),
       carrier_status = IF(carrier <=> VALUES(carrier) AND tracking_number <=> VALUES(tracking_number), carrier_status, NULL),
       carrier_status_at = IF(carrier <=> VALUES(carrier) AND tracking_number <=> VALUES(tracking_number), carrier_status_at, NULL),
       estimated_delivery_at = IF(carrier <=> VALUES(carrier) AND tracking_number <=> VALUES(tracking_number), estimated_delivery_at, NULL),
       carrier_history = IF(carrier <=> VALUES(carrier) AND tracking_number <=> VALUES(tracking_number), carrier_history, NULL),
       carrier_synced_at = IF(carrier <=> VALUES(carrier) AND tracking_number <=> VALUES(tracking_number), carrier_synced_at, NULL),
       carrier_last_attempt_at = IF(carrier <=> VALUES(carrier) AND tracking_number <=> VALUES(tracking_number), carrier_last_attempt_at, NULL),
       carrier_next_sync_at = IF(carrier <=> VALUES(carrier) AND tracking_number <=> VALUES(tracking_number), carrier_next_sync_at, NULL),
       carrier = VALUES(carrier), tracking_number = VALUES(tracking_number)`,
      [id, req.user.id, carrier || null, tracking || null],
    );
    await conn.commit();
    res.json({ message: 'Đã lưu thông tin đóng gói.' });
  } catch (error) {
    await conn.rollback();
    throw error;
  } finally {
    conn.release();
  }
}));

router.get('/sales-report', asyncHandler(async (req, res) => {
  const days = Number(req.query.days || 30);
  if (![7, 30, 90].includes(days)) throw new AppError(400, 'Khoảng thời gian không hợp lệ.');
  const [rows] = await pool.query(
    `SELECT DATE_FORMAT(o.created_at, '%Y-%m-%d') AS day, COUNT(DISTINCT o.id) AS orders,
       SUM(oi.quantity) AS units, SUM(oi.unit_price * oi.quantity) AS subtotal,
       SUM(CASE WHEN o.status = 'completed' AND o.payment_status = 'paid' AND o.payment_method <> 'cod'
                THEN oi.unit_price * oi.quantity ELSE 0 END) AS completed_paid_subtotal,
       SUM(CASE WHEN o.status = 'completed' AND o.payment_method = 'cod' AND o.payment_status = 'paid'
                THEN oi.unit_price * oi.quantity ELSE 0 END) AS completed_paid_cod_subtotal
     FROM orders o JOIN order_items oi ON oi.order_id = o.id JOIN products p ON p.id = oi.product_id
     WHERE p.seller_id = ? AND o.status IN ('confirmed','shipping','completed')
     AND o.created_at >= DATE_SUB(CURDATE(), INTERVAL ? DAY)
     GROUP BY day ORDER BY day DESC`, [req.user.id, days - 1],
  );
  res.json(rows);
}));

router.get('/vouchers', asyncHandler(async (req, res) => {
  const [rows] = await pool.query(
    `SELECT code, discount_percent, DATE_FORMAT(starts_at, '%Y-%m-%d') AS starts_on,
            DATE_FORMAT(ends_at, '%Y-%m-%d') AS ends_on, max_uses, use_count, active
     FROM promotions WHERE seller_id = ? ORDER BY active DESC, ends_at DESC, code`, [req.user.id],
  );
  res.json(rows);
}));

router.post('/vouchers', asyncHandler(async (req, res) => {
  const { starts_on, ends_on } = req.body;
  const code = typeof req.body.code === 'string' ? req.body.code.trim().toUpperCase() : '';
  const percent = Number(req.body.discount_percent);
  const maxUses = positiveInt(req.body.max_uses, 'Giới hạn lượt dùng');
  if (!/^[A-Z0-9][A-Z0-9_-]{2,39}$/.test(code)) throw new AppError(400, 'Mã cần 3–40 ký tự gồm chữ, số, gạch ngang hoặc gạch dưới.');
  if (!Number.isInteger(percent) || percent < 1 || percent > 100 || maxUses > 1000000) {
    throw new AppError(400, 'Mức giảm phải từ 1 đến 100% và giới hạn tối đa 1.000.000 lượt.');
  }
  const validDay = value => {
    if (typeof value !== 'string' || !/^[2-9]\d{3}-\d{2}-\d{2}$/.test(value)) return false;
    const time = Date.parse(value);
    return Number.isFinite(time) && new Date(time).toISOString().slice(0, 10) === value;
  };
  if (!validDay(starts_on) || !validDay(ends_on) || ends_on < starts_on) {
    throw new AppError(400, 'Nhập ngày theo YYYY-MM-DD. Ngày kết thúc phải bằng hoặc sau ngày bắt đầu.');
  }
  const [[shop]] = await pool.query("SELECT user_id FROM seller_profiles WHERE user_id = ? AND status = 'approved'", [req.user.id]);
  if (!shop) throw new AppError(403, 'Gian hàng cần được duyệt để phát hành mã.');
  try {
    await pool.query(
      'INSERT INTO promotions (code, seller_id, discount_percent, starts_at, ends_at, max_uses) VALUES (?, ?, ?, ?, ?, ?)',
      [code, req.user.id, percent, starts_on + ' 00:00:00', ends_on + ' 23:59:59', maxUses],
    );
  } catch (error) {
    if (error.code === 'ER_DUP_ENTRY') throw new AppError(409, 'Mã đã được sử dụng. Hãy chọn mã khác.');
    throw error;
  }
  res.status(201).json({ code });
}));

router.patch('/vouchers/:code', asyncHandler(async (req, res) => {
  if (typeof req.body.active !== 'boolean') throw new AppError(400, 'Trạng thái mã không hợp lệ.');
  const [result] = await pool.query(
    'UPDATE promotions SET active = ? WHERE code = ? AND seller_id = ?', [req.body.active, req.params.code, req.user.id],
  );
  if (!result.affectedRows) throw new AppError(404, 'Không tìm thấy mã của gian hàng.');
  res.json({ active: req.body.active });
}));

router.get('/payouts', asyncHandler(async (req, res) => {
  res.json(await settlementList(pool, { sellerId: req.user.id }));
}));

router.get('/revenue-analytics', asyncHandler(async (req, res) => {
  const period = ['month', 'quarter', 'year'].includes(req.query.period) ? req.query.period : 'month';
  const sellerId = req.user.id;
  const groupExpr =
    period === 'year'
      ? "CAST(YEAR(o.created_at) AS CHAR)"
      : period === 'quarter'
        ? "CONCAT(YEAR(o.created_at), '-Q', QUARTER(o.created_at))"
        : "DATE_FORMAT(o.created_at, '%Y-%m')";
  const dateFilter =
    period === 'month'
      ? 'AND o.created_at >= DATE_SUB(DATE_FORMAT(CURDATE(), "%Y-%m-01"), INTERVAL 11 MONTH)'
      : period === 'quarter'
        ? 'AND o.created_at >= DATE_SUB(CURDATE(), INTERVAL 8 QUARTER)'
        : '';

  const [series] = await pool.query(
    `SELECT ${groupExpr} AS label,
            COUNT(DISTINCT o.id) AS orders,
            COALESCE(SUM(oi.quantity), 0) AS units_sold,
            COALESCE(SUM(oi.unit_price * oi.quantity), 0) AS revenue
     FROM orders o
     JOIN order_items oi ON oi.order_id = o.id
     JOIN products p ON p.id = oi.product_id
     WHERE p.seller_id = ? AND o.status IN ('confirmed','shipping','completed') ${dateFilter}
     GROUP BY label
     ORDER BY label ASC`,
    [sellerId],
  );

  const [[totals]] = await pool.query(
    `SELECT COUNT(DISTINCT o.id) AS orders,
            COALESCE(SUM(oi.quantity), 0) AS units_sold,
            COALESCE(SUM(oi.unit_price * oi.quantity), 0) AS revenue
     FROM orders o
     JOIN order_items oi ON oi.order_id = o.id
     JOIN products p ON p.id = oi.product_id
     WHERE p.seller_id = ? AND o.status IN ('confirmed','shipping','completed')`,
    [sellerId],
  );

  res.json({
    period,
    totals: {
      revenue: Number(totals?.revenue || 0),
      orders: Number(totals?.orders || 0),
      units_sold: Number(totals?.units_sold || 0),
    },
    series: series.map(row => ({
      label: row.label,
      revenue: Number(row.revenue || 0),
      orders: Number(row.orders || 0),
      units_sold: Number(row.units_sold || 0),
    })),
  });
}));

router.get('/visit-analytics', asyncHandler(async (req, res) => {
  const period = ['day', 'month'].includes(req.query.period) ? req.query.period : 'day';
  const sellerId = req.user.id;
  const groupExpr = period === 'month'
    ? "DATE_FORMAT(created_at, '%Y-%m')"
    : "DATE_FORMAT(created_at, '%Y-%m-%d')";
  const dateFilter = period === 'month'
    ? 'AND created_at >= DATE_SUB(DATE_FORMAT(CURDATE(), "%Y-%m-01"), INTERVAL 11 MONTH)'
    : 'AND created_at >= DATE_SUB(CURDATE(), INTERVAL 29 DAY)';

  const [[summary], [series]] = await Promise.all([
    pool.query(
      `SELECT COUNT(*) AS total_visits,
              SUM(CASE WHEN DATE(created_at) = CURDATE() THEN 1 ELSE 0 END) AS today_visits,
              SUM(CASE WHEN YEAR(created_at) = YEAR(CURDATE()) AND MONTH(created_at) = MONTH(CURDATE()) THEN 1 ELSE 0 END) AS month_visits
       FROM store_visits
       WHERE seller_id = ?`,
      [sellerId],
    ),
    pool.query(
      `SELECT ${groupExpr} AS label,
              COUNT(*) AS visits,
              COUNT(DISTINCT COALESCE(CAST(visitor_user_id AS CHAR), session_key, CAST(id AS CHAR))) AS unique_visitors
       FROM store_visits
       WHERE seller_id = ? ${dateFilter}
       GROUP BY label
       ORDER BY label ASC`,
      [sellerId],
    ),
  ]);

  res.json({
    period,
    total_visits: Number(summary[0]?.total_visits || 0),
    today_visits: Number(summary[0]?.today_visits || 0),
    month_visits: Number(summary[0]?.month_visits || 0),
    series: series.map(row => ({
      label: row.label,
      visits: Number(row.visits || 0),
      unique_visitors: Number(row.unique_visitors || 0),
    })),
  });
}));

router.get('/traffic-report', asyncHandler(async (req, res) => {
  const days = Number(req.query.days || 30);
  if (![7, 30, 90].includes(days)) throw new AppError(400, 'Khoảng thời gian không hợp lệ.');
  const seller = req.user.id;
  const [[productTraffic], [shopTraffic], [conversion]] = await Promise.all([
    pool.query(
      `SELECT COUNT(*) AS views FROM buyer_product_views v JOIN products p ON p.id = v.product_id
       WHERE p.seller_id = ? AND v.viewed_on >= DATE_SUB(CURDATE(), INTERVAL ? DAY)`, [seller, days - 1],
    ),
    pool.query(
      `SELECT COUNT(*) AS views FROM buyer_shop_views
       WHERE seller_id = ? AND viewed_on >= DATE_SUB(CURDATE(), INTERVAL ? DAY)`, [seller, days - 1],
    ),
    pool.query(
      `SELECT COUNT(DISTINCT v.buyer_id) AS viewers,
              COUNT(DISTINCT CASE WHEN o.id IS NOT NULL THEN v.buyer_id END) AS purchasers
       FROM buyer_product_views v JOIN products p ON p.id = v.product_id
       LEFT JOIN order_items oi ON oi.product_id = v.product_id
       LEFT JOIN orders o ON o.id = oi.order_id AND o.user_id = v.buyer_id
         AND o.created_at >= v.first_viewed_at AND o.status IN ('confirmed','shipping','completed')
       WHERE p.seller_id = ? AND v.viewed_on >= DATE_SUB(CURDATE(), INTERVAL ? DAY)`, [seller, days - 1],
    ),
  ]);
  res.json({ product_views: productTraffic[0].views, shop_views: shopTraffic[0].views, ...conversion[0] });
}));

const complaintOwned = `EXISTS (
  SELECT 1 FROM order_items oi JOIN products p ON p.id = oi.product_id
  WHERE oi.order_id = c.order_id AND p.seller_id = ?
    AND (c.product_id IS NULL OR c.product_id = oi.product_id)
)`;

router.get('/complaints', asyncHandler(async (req, res) => {
  const [rows] = await pool.query(
    `SELECT c.id, c.order_id, c.issue_type, c.description, c.evidence_url, c.status, r.response, p.name AS product_name,
            c.return_status, c.return_address, c.return_note, c.return_carrier, c.return_tracking, c.return_updated_at, f.amount AS refund_amount, f.recorded_at AS refund_recorded_at, j.status AS automatic_refund_status
     FROM complaints c LEFT JOIN products p ON p.id = c.product_id
     LEFT JOIN seller_complaint_responses r ON r.complaint_id = c.id AND r.seller_id = ?
     LEFT JOIN order_item_refunds f ON f.complaint_id = c.id
     LEFT JOIN sepay_refund_jobs j ON j.complaint_id = c.id
     WHERE ${complaintOwned} ORDER BY c.created_at DESC LIMIT 100`, [req.user.id, req.user.id],
  );
  res.json(rows);
}));

router.patch('/complaints/:id/return', asyncHandler(async (req, res) => {
  const id = positiveInt(req.params.id, 'id');
  const action = req.body.action;
  if (!['approve', 'decline', 'receive'].includes(action)) throw new AppError(400, 'Thao tác đổi trả không hợp lệ.');
  const text = typeof req.body.text === 'string' ? req.body.text.trim() : '';
  if (action !== 'receive' && (text.length < 5 || text.length > 500)) {
    throw new AppError(400, action === 'approve' ? 'Nhập địa chỉ nhận hàng trả từ 5 đến 500 ký tự.' : 'Nhập lý do từ 5 đến 500 ký tự.');
  }
  const values = action === 'approve' ? ['approved', text, null] : action === 'decline' ? ['declined', null, text] : ['received'];
  const changes = action === 'receive' ? 'return_status = ?' : 'return_status = ?, return_address = ?, return_note = ?';
  const expected = action === 'receive' ? "c.return_status = 'sent'" : 'c.return_status IS NULL';
  const [result] = await pool.query(
    `UPDATE complaints c SET ${changes}, return_updated_at = NOW()
     WHERE c.id = ? AND c.product_id IS NOT NULL AND c.issue_type = ?
       AND c.status IN ('submitted','investigating') AND ${expected} AND ${complaintOwned}`,
    [...values, id, 'Yêu cầu đổi trả / hoàn tiền', req.user.id],
  );
  if (!result.affectedRows) throw new AppError(409, 'Yêu cầu không khả dụng hoặc đã đổi trạng thái.');
  res.json({ return_status: values[0] });
}));

router.put('/complaints/:id/response', asyncHandler(async (req, res) => {
  const id = positiveInt(req.params.id, 'complaint_id');
  const response = typeof req.body.response === 'string' ? req.body.response.trim() : '';
  if (response.length < 2 || response.length > 2000) throw new AppError(400, 'Nhập phản hồi từ 2 đến 2.000 ký tự.');
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const [[complaint]] = await conn.query(
      `SELECT c.status FROM complaints c WHERE c.id = ? AND ${complaintOwned} FOR UPDATE`, [id, req.user.id],
    );
    if (!complaint) throw new AppError(404, 'Không tìm thấy yêu cầu hỗ trợ của gian hàng.');
    if (!['submitted', 'investigating', 'undetermined'].includes(complaint.status)) {
      throw new AppError(409, 'Yêu cầu hỗ trợ đã được đóng.');
    }
    await conn.query(`INSERT INTO seller_complaint_responses(complaint_id, seller_id, response) VALUES (?, ?, ?)
      ON DUPLICATE KEY UPDATE response = VALUES(response)`, [id, req.user.id, response]);
    await conn.commit();
    res.json({ message: 'Đã gửi phản hồi.' });
  } catch (error) {
    await conn.rollback();
    throw error;
  } finally {
    conn.release();
  }
}));

router.get('/summary', asyncHandler(async (req, res) => {
  const [[products]] = await pool.query('SELECT COUNT(CASE WHEN p.variant_parent_id IS NULL THEN 1 END) products, COALESCE(SUM(p.stock),0) inventory_units FROM products p WHERE p.seller_id = ? AND p.is_active = 1 AND (p.variant_parent_id IS NULL OR EXISTS (SELECT 1 FROM products base WHERE base.id = p.variant_parent_id AND base.is_active = 1))', [req.user.id]);
  const [[sales]] = await pool.query(
    `SELECT COUNT(DISTINCT o.id) orders, COALESCE(SUM(oi.unit_price * oi.quantity),0) revenue,
            COALESCE(SUM(oi.quantity),0) units_sold
     FROM orders o JOIN order_items oi ON oi.order_id = o.id JOIN products p ON p.id = oi.product_id
     WHERE p.seller_id = ? AND o.status IN ('confirmed','shipping','completed')`, [req.user.id]);
  const [[visits]] = await pool.query(
    'SELECT COUNT(*) AS total_visits FROM store_visits WHERE seller_id = ?',
    [req.user.id],
  );
  const [[profile]] = await pool.query('SELECT farm_name, farm_address, status, review_note, citizen_id, citizen_card_date, id_card_front_url, id_card_back_url, bank_account_name, bank_name, bank_account_no, tax_id FROM seller_profiles WHERE user_id = ?', [req.user.id]);
  const [[tasks]] = await pool.query(
    `SELECT COUNT(DISTINCT CASE WHEN o.status = 'pending' THEN o.id END) pending_orders,
            COUNT(DISTINCT CASE WHEN o.status = 'confirmed' AND sh.packed_at IS NULL THEN o.id END) unpacked_orders
     FROM orders o JOIN order_items oi ON oi.order_id = o.id JOIN products p ON p.id = oi.product_id
     LEFT JOIN seller_shipments sh ON sh.order_id = o.id AND sh.seller_id = p.seller_id
     WHERE p.seller_id = ? AND o.status IN ('pending', 'confirmed')`, [req.user.id],
  );
  const [[interest]] = await pool.query(
    `SELECT
       (SELECT COUNT(*) FROM buyer_followed_shops WHERE seller_id = ?) AS follower_count,
       (SELECT COUNT(*) FROM buyer_saved_products b JOIN products p ON p.id = b.product_id
        WHERE p.seller_id = ? AND p.is_active = 1) AS saved_product_count`, [req.user.id, req.user.id],
  );
  res.json({ ...products, ...sales, total_visits: Number(visits?.total_visits || 0), ...tasks, ...interest, seller: profile || null });
}));

// Private seller dashboard data. Price comparisons are anonymized aggregates of
// currently active AgriSmart listings in the same category and unit.
router.get('/insights', asyncHandler(async (req, res) => {
  const [products] = await pool.query(
    `SELECT p.id, p.name, p.description, p.price, p.unit, p.stock, p.low_stock_threshold,
            p.origin, p.region, p.harvest_date, p.traceability_code, p.certification,
            p.storage_condition, c.name AS category_name,
            (SELECT COUNT(*) FROM products m WHERE m.category_id = p.category_id
              AND m.unit = p.unit AND m.seller_id <> p.seller_id AND m.is_active = 1 AND m.stock > 0) AS benchmark_count,
            (SELECT AVG(m.price) FROM products m WHERE m.category_id = p.category_id
              AND m.unit = p.unit AND m.seller_id <> p.seller_id AND m.is_active = 1 AND m.stock > 0) AS benchmark_average,
            (SELECT MIN(m.price) FROM products m WHERE m.category_id = p.category_id
              AND m.unit = p.unit AND m.seller_id <> p.seller_id AND m.is_active = 1 AND m.stock > 0) AS benchmark_min,
            (SELECT MAX(m.price) FROM products m WHERE m.category_id = p.category_id
              AND m.unit = p.unit AND m.seller_id <> p.seller_id AND m.is_active = 1 AND m.stock > 0) AS benchmark_max
     FROM products p LEFT JOIN categories c ON c.id = p.category_id
     WHERE p.seller_id = ? AND p.is_active = 1 ORDER BY p.name`, [req.user.id]);
  res.json({ updated_at: new Date().toISOString(), products });
}));

router.get('/reviews', asyncHandler(async (req, res) => {
  const [rows] = await pool.query(
    `SELECT r.id, r.rating, r.comment, r.created_at, u.name customer_name, p.name product_name
     FROM reviews r JOIN products p ON p.id = r.product_id JOIN users u ON u.id = r.user_id
     WHERE p.seller_id = ? ORDER BY r.created_at DESC`, [req.user.id]);
  res.json(rows);
}));

router.patch('/profile', asyncHandler(async (req, res) => {
  const citizenId = req.body.citizen_id ? String(req.body.citizen_id).trim() : null;
  const citizenCardDate = req.body.citizen_card_date ? String(req.body.citizen_card_date).trim() : null;
  const idCardFrontUrl = req.body.id_card_front_url ? String(req.body.id_card_front_url).trim() : null;
  const idCardBackUrl = req.body.id_card_back_url ? String(req.body.id_card_back_url).trim() : null;
  const farmName = req.body.farm_name ? String(req.body.farm_name).trim() : null;
  const farmAddress = req.body.farm_address ? String(req.body.farm_address).trim() : null;

  if (farmName && (farmName.length < 2 || farmName.length > 180)) {
    throw new AppError(400, 'Tên gian hàng cần từ 2 đến 180 ký tự');
  }
  if (farmAddress && (farmAddress.length < 5 || farmAddress.length > 500)) {
    throw new AppError(400, 'Địa chỉ nông trại cần từ 5 đến 500 ký tự');
  }
  if (citizenId && !/^\d{12}$/.test(citizenId)) {
    throw new AppError(400, 'Số Căn cước công dân phải gồm đúng 12 chữ số');
  }

  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const [[existing]] = await conn.query('SELECT user_id, status FROM seller_profiles WHERE user_id = ? FOR UPDATE', [req.user.id]);
    if (!existing) throw new AppError(404, 'Không tìm thấy hồ sơ gian hàng');

    await conn.query(
      `UPDATE seller_profiles
       SET farm_name = COALESCE(?, farm_name),
           farm_address = COALESCE(?, farm_address),
           citizen_id = COALESCE(?, citizen_id),
           citizen_card_date = COALESCE(?, citizen_card_date),
           id_card_front_url = COALESCE(?, id_card_front_url),
           id_card_back_url = COALESCE(?, id_card_back_url),
           status = 'pending',
           reviewed_at = NULL,
           reviewed_by = NULL,
           review_note = NULL
       WHERE user_id = ?`,
      [farmName, farmAddress, citizenId, citizenCardDate, idCardFrontUrl, idCardBackUrl, req.user.id]
    );

    await conn.query(
      'INSERT INTO notifications(user_id, type, title, message) VALUES(?, ?, ?, ?)',
      [req.user.id, 'seller_resubmitted', 'Đã gửi lại hồ sơ CCCD', 'Hồ sơ Căn cước công dân của bạn đã được cập nhật và đang chờ Ban quản trị xét duyệt lại.']
    );

    await conn.commit();

    const [[updated]] = await pool.query(
      'SELECT farm_name, farm_address, status, review_note, citizen_id, citizen_card_date, id_card_front_url, id_card_back_url FROM seller_profiles WHERE user_id = ?',
      [req.user.id]
    );
    res.json({ message: 'Đã gửi lại hồ sơ thành công', profile: updated });
  } catch (err) {
    await conn.rollback();
    throw err;
  } finally {
    conn.release();
  }
}));

router.get('/food-safety-certificate', asyncHandler(async (req, res) => {
  const [[cert]] = await pool.query(
    `SELECT id, seller_id, file_name, mime_type, file_size, status, review_note, reviewed_at, created_at, updated_at
     FROM seller_food_safety_certificates
     WHERE seller_id = ?`,
    [req.user.id],
  );
  res.json(cert || null);
}));

router.get('/food-safety-certificate/file', asyncHandler(async (req, res) => {
  const [[cert]] = await pool.query(
    `SELECT file_name, mime_type, file_data
     FROM seller_food_safety_certificates
     WHERE seller_id = ?`,
    [req.user.id],
  );
  if (!cert) throw new AppError(404, 'Gian hàng chưa tải lên chứng chỉ an toàn thực phẩm.');
  res
    .type(cert.mime_type)
    .set('X-Content-Type-Options', 'nosniff')
    .set('Cache-Control', 'private, no-store')
    .set('Content-Disposition', `inline; filename="${encodeURIComponent(cert.file_name)}"`)
    .send(cert.file_data);
}));

router.put('/food-safety-certificate', asyncHandler(async (req, res) => {
  const parsed = parseCertificateDataUrl(req.body.file_data, req.body.file_name);
  await pool.query(
    `INSERT INTO seller_food_safety_certificates (seller_id, file_name, mime_type, file_size, file_data, status, review_note, reviewed_by, reviewed_at)
     VALUES (?, ?, ?, ?, ?, 'pending', NULL, NULL, NULL)
     ON DUPLICATE KEY UPDATE
       file_name = VALUES(file_name),
       mime_type = VALUES(mime_type),
       file_size = VALUES(file_size),
       file_data = VALUES(file_data),
       status = 'pending',
       review_note = NULL,
       reviewed_by = NULL,
       reviewed_at = NULL`,
    [req.user.id, parsed.fileName, parsed.mimeType, parsed.fileSize, parsed.buffer],
  );
  const [[saved]] = await pool.query(
    `SELECT id, seller_id, file_name, mime_type, file_size, status, review_note, reviewed_at, created_at, updated_at
     FROM seller_food_safety_certificates WHERE seller_id = ?`,
    [req.user.id],
  );
  res.json(saved);
}));

module.exports = router;
