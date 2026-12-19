const { randomUUID } = require('node:crypto');
const QRCode = require('qrcode');
const router = require('express').Router();
const { raw } = require('express');
const pool = require('../db');
const { auth, allowRoles, requireApprovedSeller } = require('../middleware');
const AppError = require('../lib/AppError');
const asyncHandler = require('../lib/asyncHandler');
const { positiveInt } = require('../lib/validate');
const { writePrivateFile, deletePrivateFile } = require('../services/privateFileStore');
const { configuredShops, isGhn, synchronizeGhn, serializeTracking } = require('../services/ghnTracking');
const { shippingConfig } = require('../services/ghnShipping');
const { settlementList } = require('../services/sellerSettlement');
const { parseOptionalJpeg } = require('../lib/jpeg');
const { parseCertificateDataUrl, parseCertificateBuffer, MAX_CERT_BYTES, ALLOWED_MIMES, matchesMagicBytes } = require('../lib/certificateFile');
const { createDirectUpload, readDirectUpload, deleteDirectUpload } = require('../services/directUploads');
const {
  MAX_VIDEO_BYTES, ALLOWED_VIDEO_MIMES, saveProductVideo, removeProductVideoFiles,
  validateVideoBuffer, pendingVideoObjectKey, videoObjectKey,
} = require('../lib/videoFile');
const { getStorageDriver, createStoredObjectUploadUrl, getStoredObject, headStoredObject, copyStoredObject, deleteStoredObject } = require('../services/objectStorage');
const { notifyUser } = require('../services/notificationService');
const { createOpeningBatch, allocateOrderItemToBatches } = require('../services/productBatchInventory');
const { encryptSensitive, decryptSensitive, encryptBuffer, decryptBuffer } = require('../lib/sensitiveDocuments');
const { parseSellerIdentityDocuments } = require('../lib/sellerIdentityDocuments');

router.use(auth(), allowRoles('seller'));
router.use((req, res, next) => {
  const profileSetup = req.path === '/profile' || req.path.startsWith('/profile/storefront') || req.path.startsWith('/food-safety-certificate');
  if (profileSetup || ['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();
  return requireApprovedSeller(req, res, next);
});
router.use(require('./sellerGhn'));

const PRODUCT_PHOTO_MAX_BYTES = 4 * 1024 * 1024;
const PRODUCT_PHOTO_MIMES = new Set(['image/jpeg']);

router.post('/product-photos/upload-url', asyncHandler(async (req, res) => {
  const upload = await createDirectUpload({
    purpose: 'product-photo-create', userId: Number(req.user.id), mimeType: String(req.body.mime_type || ''),
    size: Number(req.body.size), maxBytes: PRODUCT_PHOTO_MAX_BYTES, allowedMimes: PRODUCT_PHOTO_MIMES,
  });
  res.json(upload);
}));

router.get('/products', asyncHandler(async (req, res) => {
  const [rows] = await pool.query(
    `SELECT p.*, c.name category_name, c.slug category_slug,
       (SELECT pc.status FROM product_food_safety_certificates pc WHERE pc.product_id = COALESCE(p.variant_parent_id, p.id) LIMIT 1) AS product_food_safety_status,
       (SELECT COUNT(*) FROM product_photos ph WHERE ph.product_id = p.id) AS photo_count,
       (SELECT COUNT(*) FROM product_batches b WHERE b.product_id = p.id AND b.status = 'pending' AND b.is_legacy = FALSE) AS pending_batch_count,
       (SELECT COUNT(*) FROM product_batches b WHERE b.product_id = p.id AND b.status = 'approved' AND b.remaining_quantity > 0
          AND b.expiry_date >= CURRENT_DATE AND b.expiry_date < DATE_ADD(CURRENT_DATE, INTERVAL 15 DAY)) AS expiring_batch_count
     FROM products p
     LEFT JOIN categories c ON c.id = p.category_id
     WHERE p.seller_id = ? ORDER BY p.created_at DESC`, [req.user.id]);
  res.json(rows);
}));

router.delete('/products/:id', asyncHandler(async (req, res) => {
  const id = positiveInt(req.params.id, 'product_id');
  const conn = await pool.getConnection();
  let deletedIds = [];
  let photoKeys = [];
  try {
    await conn.beginTransaction();
    const [[product]] = await conn.query(
      'SELECT id, variant_parent_id FROM products WHERE id = ? AND seller_id = ? FOR UPDATE', [id, req.user.id],
    );
    if (!product) throw new AppError(404, 'Không tìm thấy sản phẩm trong gian hàng của bạn.');
    const [rows] = product.variant_parent_id
      ? [[product]]
      : await conn.query('SELECT id FROM products WHERE seller_id = ? AND (id = ? OR variant_parent_id = ?) FOR UPDATE', [req.user.id, id, id]);
    deletedIds = rows.map(row => Number(row.id));
    const [orderRows] = await conn.query('SELECT 1 FROM order_items WHERE product_id IN (?) LIMIT 1', [deletedIds]);
    if (orderRows.length) throw new AppError(409, 'Không thể xóa vì sản phẩm đã phát sinh đơn hàng; hãy ẩn sản phẩm để giữ lịch sử giao dịch.');
    const [reviewRows] = await conn.query('SELECT 1 FROM reviews WHERE product_id IN (?) LIMIT 1', [deletedIds]);
    if (reviewRows.length) throw new AppError(409, 'Không thể xóa vì sản phẩm đã có đánh giá; hãy ẩn sản phẩm để giữ lịch sử.');
    const [photos] = await conn.query('SELECT storage_key FROM product_photos WHERE product_id IN (?) AND storage_key IS NOT NULL', [deletedIds]);
    photoKeys = photos.map(row => row.storage_key).filter(Boolean);
    await conn.query('DELETE FROM products WHERE id IN (?) AND seller_id = ?', [deletedIds, req.user.id]);
    await conn.commit();
  } catch (error) {
    await conn.rollback();
    throw error;
  } finally {
    conn.release();
  }
  await Promise.allSettled([
    ...photoKeys.map(key => deleteStoredObject(key)),
    ...deletedIds.map(productId => removeProductVideoFiles(productId)),
  ]);
  res.json({ message: deletedIds.length > 1 ? 'Đã xóa sản phẩm và các quy cách đi kèm.' : 'Đã xóa sản phẩm.' });
}));

router.get('/batches', asyncHandler(async (req, res) => {
  const [rows] = await pool.query(
    `SELECT b.id, b.batch_code, b.product_id, p.name AS product_name, p.unit, p.image_url,
            b.harvest_date, b.expiry_date, b.quality_standard, b.region, b.storage_condition, b.notes,
            b.quantity, b.remaining_quantity, b.status, b.review_note, b.reviewed_at, b.created_at, b.is_legacy
     FROM product_batches b JOIN products p ON p.id = b.product_id
     WHERE p.seller_id = ? ORDER BY b.is_legacy, b.created_at DESC, b.id DESC LIMIT 500`, [req.user.id],
  );
  res.json(rows.map(row => ({ ...row, is_legacy: Boolean(row.is_legacy) })));
}));

router.post('/batches', asyncHandler(async (req, res) => {
  const productId = positiveInt(req.body.product_id, 'product_id');
  const quantity = positiveInt(req.body.quantity, 'quantity');
  const harvestDate = typeof req.body.harvest_date === 'string' ? req.body.harvest_date.trim() : '';
  const expiryDate = typeof req.body.expiry_date === 'string' && req.body.expiry_date.trim() ? req.body.expiry_date.trim() : null;
  const isDate = value => /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(value)) && new Date(`${value}T00:00:00Z`).toISOString().slice(0, 10) === value;
  if (!isDate(harvestDate) || harvestDate > new Date().toISOString().slice(0, 10)) {
    throw new AppError(400, 'Ngày thu hoạch phải là ngày hợp lệ, không nằm trong tương lai.');
  }
  if (expiryDate && (!isDate(expiryDate) || expiryDate < harvestDate)) {
    throw new AppError(400, 'Hạn sử dụng phải hợp lệ và không trước ngày thu hoạch.');
  }
  const text = (value, max, label) => {
    const result = typeof value === 'string' ? value.trim() : '';
    if (result.length > max) throw new AppError(400, `${label} tối đa ${max} ký tự.`);
    return result || null;
  };
  const qualityStandard = text(req.body.quality_standard, 160, 'Tiêu chuẩn chất lượng');
  const region = text(req.body.region, 160, 'Vùng thu hoạch');
  const storage = text(req.body.storage_condition, 255, 'Điều kiện bảo quản');
  const notes = text(req.body.notes, 255, 'Ghi chú');
  const [[product]] = await pool.query(
    `SELECT p.id, p.harvest_date, p.storage_condition, p.region,
       (SELECT c.status FROM product_food_safety_certificates c WHERE c.product_id = COALESCE(p.variant_parent_id, p.id) LIMIT 1) AS food_safety_status
     FROM products p WHERE p.id = ? AND p.seller_id = ? AND p.is_active = 1`, [productId, req.user.id],
  );
  if (!product) throw new AppError(404, 'Không tìm thấy sản phẩm đang hoạt động trong gian hàng của bạn.');
  if (!['pending', 'verified'].includes(product.food_safety_status)) throw new AppError(409, 'Cần gửi minh chứng ATTP cho sản phẩm trước khi tạo lô để bán.');

  const batchCode = `BATCH-${new Date().toISOString().slice(0, 10).replace(/-/g, '')}-${randomUUID().replace(/-/g, '').slice(0, 10).toUpperCase()}`;
  const [inserted] = await pool.query(
    `INSERT INTO product_batches
       (batch_code, product_id, harvest_date, expiry_date, quality_standard, region, storage_condition, notes,
        created_by, quantity, remaining_quantity, status, is_legacy)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', FALSE)`,
    [batchCode, productId, harvestDate, expiryDate, qualityStandard, region, storage, notes, req.user.id, quantity, quantity],
  );
  res.status(201).json({ id: inserted.insertId, batch_code: batchCode, product_id: productId, status: 'pending', quantity });
}));

router.get('/batches/:id/trace-label', asyncHandler(async (req, res) => {
  const batchId = positiveInt(req.params.id, 'batch_id');
  const [[batch]] = await pool.query(
    `SELECT b.batch_code, b.status, p.name AS product_name
     FROM product_batches b JOIN products p ON p.id = b.product_id
     WHERE b.id = ? AND p.seller_id = ?`, [batchId, req.user.id],
  );
  if (!batch) throw new AppError(404, 'Không tìm thấy lô hàng trong gian hàng của bạn.');
  if (batch.status !== 'approved') throw new AppError(409, 'Mã QR chỉ có sau khi lô được quản trị viên xác minh.');
  res.json({
    name: batch.product_name, code: batch.batch_code,
    image: await QRCode.toDataURL(batch.batch_code, { width: 480, margin: 4 }),
  });
}));

router.get('/products/:id/food-safety-certificate', asyncHandler(async (req, res) => {
  const productId = positiveInt(req.params.id, 'product_id');
  const [[certificate]] = await pool.query(
    `SELECT id, product_id, seller_id, file_name, mime_type, file_size, status, review_note, reviewed_at, created_at, updated_at
     FROM product_food_safety_certificates WHERE product_id = ? AND seller_id = ?`, [productId, req.user.id],
  );
  res.json(certificate || null);
}));

router.post('/products/:id/food-safety-certificate/upload-url', asyncHandler(async (req, res) => {
  const productId = positiveInt(req.params.id, 'product_id');
  const [[product]] = await pool.query('SELECT id FROM products WHERE id = ? AND seller_id = ?', [productId, req.user.id]);
  if (!product) throw new AppError(404, 'Không tìm thấy sản phẩm trong gian hàng của bạn.');
  const upload = await createDirectUpload({
    purpose: 'product-certificate', userId: Number(req.user.id), contextId: productId,
    mimeType: String(req.body.mime_type || ''), size: Number(req.body.size),
    maxBytes: MAX_CERT_BYTES, allowedMimes: new Set(Object.keys(ALLOWED_MIMES)),
  });
  res.json(upload);
}));

router.get('/products/:id/food-safety-certificate/file', asyncHandler(async (req, res) => {
  const productId = positiveInt(req.params.id, 'product_id');
  const [[certificate]] = await pool.query(
    `SELECT file_name, mime_type, file_data FROM product_food_safety_certificates
     WHERE product_id = ? AND seller_id = ?`, [productId, req.user.id],
  );
  if (!certificate) throw new AppError(404, 'Sản phẩm chưa có tệp minh chứng ATTP.');
  res.type(certificate.mime_type).set('X-Content-Type-Options', 'nosniff')
    .set('Cache-Control', 'private, no-store')
    .set('Content-Disposition', `inline; filename="${encodeURIComponent(certificate.file_name)}"`)
    .send(certificate.file_data);
}));

router.put('/products/:id/food-safety-certificate', asyncHandler(async (req, res) => {
  const productId = positiveInt(req.params.id, 'product_id');
  let parsed;
  let pendingKey;
  if (req.body.upload_id) {
    const pending = await readDirectUpload({
      purpose: 'product-certificate', userId: Number(req.user.id), contextId: productId,
      uploadId: req.body.upload_id, mimeType: String(req.body.mime_type || ''),
      expectedSize: Number(req.body.size), maxBytes: MAX_CERT_BYTES, allowedMimes: new Set(Object.keys(ALLOWED_MIMES)),
      validate: buffer => matchesMagicBytes(String(req.body.mime_type || ''), buffer),
    });
    pendingKey = pending.key;
    parsed = parseCertificateBuffer(pending.buffer, pending.mimeType, req.body.file_name);
  } else {
    parsed = parseCertificateDataUrl(req.body.file_data, req.body.file_name);
  }
  const [[product]] = await pool.query('SELECT id FROM products WHERE id = ? AND seller_id = ?', [productId, req.user.id]);
  if (!product) throw new AppError(404, 'Không tìm thấy sản phẩm trong gian hàng của bạn.');
  await pool.query(
    `INSERT INTO product_food_safety_certificates (product_id, seller_id, file_name, mime_type, file_size, file_data, status, review_note, reviewed_by, reviewed_at)
     VALUES (?, ?, ?, ?, ?, ?, 'pending', NULL, NULL, NULL)
     ON DUPLICATE KEY UPDATE file_name = VALUES(file_name), mime_type = VALUES(mime_type),
       file_size = VALUES(file_size), file_data = VALUES(file_data), status = 'pending',
       review_note = NULL, reviewed_by = NULL, reviewed_at = NULL`,
    [productId, req.user.id, parsed.fileName, parsed.mimeType, parsed.fileSize, parsed.buffer],
  );
  if (pendingKey) await deleteDirectUpload(pendingKey).catch(() => {});
  const [[saved]] = await pool.query(
    `SELECT id, product_id, seller_id, file_name, mime_type, file_size, status, review_note, reviewed_at, created_at, updated_at
     FROM product_food_safety_certificates WHERE product_id = ? AND seller_id = ?`, [productId, req.user.id],
  );
  res.json(saved);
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
    await createOpeningBatch(conn, { productId: inserted.insertId, sellerId: req.user.id, stock });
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
    `SELECT oi.id AS order_item_id, oi.order_id, oi.product_id, oi.product_name, oi.quantity, oi.unit_price
     FROM order_items oi JOIN products p ON p.id = oi.product_id
     WHERE p.seller_id = ? AND oi.order_id IN (?) ORDER BY oi.id`,
    [sellerId, orders.map(order => order.id)],
  );
  const [batchAllocations] = items.length ? await pool.query(
    `SELECT ob.order_item_id, b.batch_code, ob.quantity
     FROM order_item_batches ob JOIN product_batches b ON b.id = ob.batch_id
     WHERE ob.order_item_id IN (?) ORDER BY b.expiry_date IS NULL, b.expiry_date, b.harvest_date, b.id`,
    [items.map(item => item.order_item_id)],
  ) : [[]];
  const batchesByItem = new Map();
  for (const allocation of batchAllocations) {
    const group = batchesByItem.get(allocation.order_item_id) || [];
    group.push({ batch_code: allocation.batch_code, quantity: allocation.quantity });
    batchesByItem.set(allocation.order_item_id, group);
  }
  const itemsByOrder = new Map();
  for (const item of items) {
    const group = itemsByOrder.get(item.order_id) || [];
    group.push({ product_id: item.product_id, product_name: item.product_name, quantity: item.quantity, unit_price: item.unit_price,
      batches: batchesByItem.get(item.order_item_id) || [] });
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
    const [createdItems] = await conn.query(
      'SELECT id, product_id, quantity FROM order_items WHERE order_id = ? ORDER BY id', [orderId],
    );
    for (const item of createdItems) {
      await allocateOrderItemToBatches(conn, item.id, item.product_id, item.quantity);
    }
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

router.post('/products/:id/photos/upload-url', asyncHandler(async (req, res) => {
  const productId = positiveInt(req.params.id, 'product_id');
  const [[product]] = await pool.query('SELECT id FROM products WHERE id = ? AND seller_id = ?', [productId, req.user.id]);
  if (!product) throw new AppError(404, 'Không tìm thấy sản phẩm.');
  const upload = await createDirectUpload({
    purpose: 'product-photo', userId: Number(req.user.id), contextId: productId,
    mimeType: String(req.body.mime_type || ''), size: Number(req.body.size),
    maxBytes: PRODUCT_PHOTO_MAX_BYTES, allowedMimes: PRODUCT_PHOTO_MIMES,
  });
  res.json(upload);
}));

router.put('/products/:id/photos', asyncHandler(async (req, res) => {
  const productId = positiveInt(req.params.id, 'product_id');
  const images = req.body.images;
  if (!Array.isArray(images) || !images.length || images.length > 5) throw new AppError(400, 'Chọn từ 1 đến 5 ảnh.');
  const declaredTotal = images.reduce((sum, image) => sum + (Number(image?.size) || 0), 0);
  if (declaredTotal > 8 * 1024 * 1024) {
    throw new AppError(413, 'Tổng dung lượng ảnh tối đa 8 MB.');
  }
  const [[ownedProduct]] = await pool.query('SELECT id FROM products WHERE id = ? AND seller_id = ?', [productId, req.user.id]);
  if (!ownedProduct) throw new AppError(404, 'Không tìm thấy sản phẩm.');
  const photos = []; const pendingKeys = [];
  try {
    for (const image of images) {
      if (image?.upload_id) {
        const pending = await readDirectUpload({
          purpose: 'product-photo', userId: Number(req.user.id), contextId: productId,
          uploadId: image.upload_id, mimeType: image.mimeType, expectedSize: Number(image.size),
          maxBytes: PRODUCT_PHOTO_MAX_BYTES, allowedMimes: PRODUCT_PHOTO_MIMES,
          validate: buffer => buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff,
        });
        photos.push(pending.buffer); pendingKeys.push(pending.key);
      } else {
        const parsed = parseOptionalJpeg(image);
        if (!parsed) throw new AppError(400, 'Ảnh không hợp lệ.');
        photos.push(Buffer.from(parsed.data, 'base64'));
      }
    }
  } catch (error) {
    await Promise.all(pendingKeys.map(key => deleteDirectUpload(key).catch(() => {})));
    throw error;
  }
  if (photos.reduce((sum, bytes) => sum + bytes.length, 0) > 8 * 1024 * 1024) {
    await Promise.all(pendingKeys.map(key => deleteDirectUpload(key).catch(() => {})));
    throw new AppError(413, 'Tổng dung lượng ảnh tối đa 8 MB.');
  }
  const conn = await pool.getConnection();
  const storedKeys = [];
  let oldKeys = [];
  try {
    for (const photo of photos) storedKeys.push(await writePrivateFile(photo));
    await conn.beginTransaction();
    const [[product]] = await conn.query('SELECT id FROM products WHERE id = ? AND seller_id = ? FOR UPDATE', [productId, req.user.id]);
    if (!product) throw new AppError(404, 'Không tìm thấy sản phẩm.');
    const [oldPhotos] = await conn.query('SELECT storage_key FROM product_photos WHERE product_id = ?', [productId]);
    oldKeys = oldPhotos.map(photo => photo.storage_key).filter(Boolean);
    await conn.query('DELETE FROM product_photos WHERE product_id = ?', [productId]);
    await conn.query('INSERT INTO product_photos(product_id, position, jpeg, storage_key) VALUES ?',
      [storedKeys.map((key, index) => [productId, index + 1, null, key])]);
    await conn.commit();
    await Promise.all(pendingKeys.map(key => deleteDirectUpload(key).catch(() => {})));
    await Promise.all(oldKeys.map(key => deletePrivateFile(key).catch(() => {})));
    res.json({ photo_count: photos.length });
  } catch (error) {
    await conn.rollback();
    await Promise.all(storedKeys.map(key => deletePrivateFile(key).catch(() => {})));
    await Promise.all(pendingKeys.map(key => deleteDirectUpload(key).catch(() => {})));
    throw error;
  } finally {
    conn.release();
  }
}));

router.post('/products/:id/video/upload-url', asyncHandler(async (req, res) => {
  const productId = positiveInt(req.params.id, 'product_id');
  const [[product]] = await pool.query('SELECT id FROM products WHERE id = ? AND seller_id = ?', [productId, req.user.id]);
  if (!product) throw new AppError(404, 'Không tìm thấy sản phẩm.');
  const mimeType = String(req.body.mime_type || '');
  const size = Number(req.body.size);
  if (!Object.hasOwn(ALLOWED_VIDEO_MIMES, mimeType)) {
    throw new AppError(400, 'Định dạng video không hợp lệ. Chỉ chấp nhận MP4, WebM hoặc MOV.');
  }
  if (!Number.isSafeInteger(size) || size < 12 || size > MAX_VIDEO_BYTES) {
    throw new AppError(size > MAX_VIDEO_BYTES ? 413 : 400, 'Dung lượng video tối đa là 15 MB.');
  }
  if (getStorageDriver() !== 's3') return res.json({ direct_upload: false });
  const uploadId = randomUUID();
  const objectKey = pendingVideoObjectKey(productId, uploadId, mimeType);
  const uploadUrl = await createStoredObjectUploadUrl(objectKey, mimeType, 300);
  res.json({ direct_upload: true, upload_url: uploadUrl, upload_id: uploadId, mime_type: mimeType, expires_in: 300 });
}));

router.post('/products/:id/video/confirm', asyncHandler(async (req, res) => {
  const productId = positiveInt(req.params.id, 'product_id');
  const [[product]] = await pool.query('SELECT id FROM products WHERE id = ? AND seller_id = ?', [productId, req.user.id]);
  if (!product) throw new AppError(404, 'Không tìm thấy sản phẩm.');
  const mimeType = String(req.body.mime_type || '');
  const uploadId = String(req.body.upload_id || '');
  const pendingKey = pendingVideoObjectKey(productId, uploadId, mimeType);
  let metadata;
  try { metadata = await headStoredObject(pendingKey); }
  catch (error) {
    if (error?.$metadata?.httpStatusCode === 404 || error?.name === 'NoSuchKey' || error?.name === 'NotFound') {
      throw new AppError(400, 'Chưa tải video lên hoặc phiên tải đã hết hạn. Hãy thử tải lại.');
    }
    throw error;
  }
  if (metadata.size < 12) {
    await deleteStoredObject(pendingKey).catch(() => {});
    throw new AppError(400, 'Tệp video trống hoặc không hợp lệ.');
  }
  if (metadata.size > MAX_VIDEO_BYTES) {
    await deleteStoredObject(pendingKey).catch(() => {});
    throw new AppError(413, 'Dung lượng video tối đa là 15 MB.');
  }
  const object = await getStoredObject(pendingKey);
  let validated;
  try {
    validated = validateVideoBuffer(mimeType, object.buffer);
  } catch (error) {
    await deleteStoredObject(pendingKey).catch(() => {});
    throw error;
  }
  const finalKey = videoObjectKey(productId, validated.ext);
  await copyStoredObject(pendingKey, finalKey, mimeType);
  const videoUrl = `/api/products/${productId}/video`;
  try {
    await pool.query('UPDATE products SET video_url = ? WHERE id = ? AND seller_id = ?', [videoUrl, productId, req.user.id]);
    await Promise.all(Object.values(ALLOWED_VIDEO_MIMES)
      .filter(ext => ext !== validated.ext)
      .map(ext => deleteStoredObject(videoObjectKey(productId, ext))));
  } finally {
    await deleteStoredObject(pendingKey).catch(() => {});
  }
  res.json({ video_url: videoUrl, mime_type: mimeType, size: object.size });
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
       SUM(CASE WHEN o.status = 'completed' AND o.payment_status = 'paid' THEN oi.quantity ELSE 0 END) AS units,
       SUM(CASE WHEN o.status = 'completed' AND o.payment_status = 'paid' THEN GREATEST(oi.unit_price * oi.quantity - COALESCE(rf.amount,0),0) ELSE 0 END) AS subtotal,
       SUM(CASE WHEN o.status IN ('confirmed','shipping','completed') THEN oi.unit_price * oi.quantity ELSE 0 END) AS pipeline_subtotal,
       SUM(CASE WHEN o.status = 'completed' AND o.payment_status = 'paid' AND o.payment_method <> 'cod'
                THEN GREATEST(oi.unit_price * oi.quantity - COALESCE(rf.amount,0),0) ELSE 0 END) AS completed_paid_subtotal,
       SUM(CASE WHEN o.status = 'completed' AND o.payment_method = 'cod' AND o.payment_status = 'paid'
                THEN GREATEST(oi.unit_price * oi.quantity - COALESCE(rf.amount,0),0) ELSE 0 END) AS completed_paid_cod_subtotal
     FROM orders o JOIN order_items oi ON oi.order_id = o.id JOIN products p ON p.id = oi.product_id
     LEFT JOIN order_item_refunds rf ON rf.order_id=o.id AND rf.product_id=oi.product_id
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
            COALESCE(SUM(GREATEST(oi.unit_price * oi.quantity - COALESCE(rf.amount,0),0)), 0) AS revenue
     FROM orders o
     JOIN order_items oi ON oi.order_id = o.id
     JOIN products p ON p.id = oi.product_id
     LEFT JOIN order_item_refunds rf ON rf.order_id=o.id AND rf.product_id=oi.product_id
     WHERE p.seller_id = ? AND o.status = 'completed' AND o.payment_status = 'paid' ${dateFilter}
     GROUP BY label
     ORDER BY label ASC`,
    [sellerId],
  );

  const [[totals]] = await pool.query(
    `SELECT COUNT(DISTINCT o.id) AS orders,
            COALESCE(SUM(oi.quantity), 0) AS units_sold,
            COALESCE(SUM(GREATEST(oi.unit_price * oi.quantity - COALESCE(rf.amount,0),0)), 0) AS revenue
     FROM orders o
     JOIN order_items oi ON oi.order_id = o.id
     JOIN products p ON p.id = oi.product_id
     LEFT JOIN order_item_refunds rf ON rf.order_id=o.id AND rf.product_id=oi.product_id
     WHERE p.seller_id = ? AND o.status = 'completed' AND o.payment_status = 'paid'`,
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
      `SELECT c.status, c.user_id, c.order_id FROM complaints c WHERE c.id = ? AND ${complaintOwned} FOR UPDATE`, [id, req.user.id],
    );
    if (!complaint) throw new AppError(404, 'Không tìm thấy yêu cầu hỗ trợ của gian hàng.');
    if (!['submitted', 'investigating', 'undetermined'].includes(complaint.status)) {
      throw new AppError(409, 'Yêu cầu hỗ trợ đã được đóng.');
    }
    await conn.query(`INSERT INTO seller_complaint_responses(complaint_id, seller_id, response) VALUES (?, ?, ?)
      ON DUPLICATE KEY UPDATE response = VALUES(response)`, [id, req.user.id, response]);
    await conn.query('INSERT INTO complaint_messages (complaint_id, sender_id, body, internal_only) VALUES (?,?,?,FALSE)', [id, req.user.id, response]);
    await conn.query(`INSERT INTO complaint_timeline_events (complaint_id, actor_id, event_type, note)
      VALUES (?, ?, 'seller_response', ?)`, [id, req.user.id, response.slice(0, 1000)]);
    await notifyUser(conn, complaint.user_id, { type: 'complaint_update', title: 'Gian hàng đã phản hồi khiếu nại', message: `Đơn #${complaint.order_id} có phản hồi mới từ người bán.`, orderId: complaint.order_id });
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
    `SELECT COUNT(DISTINCT o.id) orders,
            COUNT(DISTINCT CASE WHEN o.status='completed' AND o.payment_status='paid' THEN o.id END) completed_paid_orders,
            COUNT(DISTINCT CASE WHEN o.status='pending' THEN o.id END) pending_orders,
            COUNT(DISTINCT CASE WHEN o.status IN ('confirmed','shipping') THEN o.id END) processing_orders,
            COUNT(DISTINCT CASE WHEN o.status='cancelled' THEN o.id END) cancelled_orders,
            COALESCE(SUM(CASE WHEN o.status='completed' AND o.payment_status='paid' THEN GREATEST(oi.unit_price * oi.quantity - COALESCE(rf.amount,0),0) ELSE 0 END),0) revenue,
            COALESCE(SUM(CASE WHEN o.status='completed' AND o.payment_status='paid' THEN oi.quantity ELSE 0 END),0) units_sold
     FROM orders o JOIN order_items oi ON oi.order_id = o.id JOIN products p ON p.id = oi.product_id
     LEFT JOIN order_item_refunds rf ON rf.order_id=o.id AND rf.product_id=oi.product_id
     WHERE p.seller_id = ?`, [req.user.id]);
  const [[visits]] = await pool.query(
    'SELECT COUNT(*) AS total_visits FROM store_visits WHERE seller_id = ?',
    [req.user.id],
  );
  const [[views]] = await pool.query(
    'SELECT COUNT(*) AS total_views FROM buyer_product_views v JOIN products p ON p.id=v.product_id WHERE p.seller_id = ?',
    [req.user.id],
  );
  const [[reviewStats]] = await pool.query(
    'SELECT COUNT(*) AS review_count, COALESCE(AVG(rating),0) AS average_rating FROM reviews r JOIN products p ON p.id=r.product_id WHERE p.seller_id = ?',
    [req.user.id],
  );
  const [[complaintStats]] = await pool.query(
    `SELECT COUNT(DISTINCT c.id) AS complaint_count FROM complaints c
     JOIN order_items oi ON oi.order_id=c.order_id JOIN products p ON p.id=oi.product_id WHERE p.seller_id=?`, [req.user.id],
  );
  const [[profile]] = await pool.query('SELECT farm_name, farm_address, description, logo_url, cover_image_url, created_at, status, review_note, citizen_id, citizen_card_date, id_card_front_url, id_card_back_url, bank_account_name, bank_name, bank_account_no, tax_id FROM seller_profiles WHERE user_id = ?', [req.user.id]);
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
  res.set('Cache-Control', 'private, no-store').json({ ...products, ...sales, total_visits: Number(visits?.total_visits || 0), total_views: Number(views?.total_views || 0),
    review_count: Number(reviewStats?.review_count || 0), average_rating: Number(reviewStats?.average_rating || 0),
    complaint_count: Number(complaintStats?.complaint_count || 0), ...tasks, ...interest,
    seller: profile ? { ...profile, citizen_id: decryptSensitive(profile.citizen_id),
      id_card_front_url: decryptSensitive(profile.id_card_front_url), id_card_back_url: decryptSensitive(profile.id_card_back_url),
      bank_account_name: decryptSensitive(profile.bank_account_name), bank_name: decryptSensitive(profile.bank_name),
      bank_account_no: decryptSensitive(profile.bank_account_no), tax_id: decryptSensitive(profile.tax_id) } : null });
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

function optionalHttpsUrl(value, label) {
  const trimmed = value == null ? '' : String(value).trim();
  if (!trimmed) return null;
  if (trimmed.length > 1000) throw new AppError(400, `${label} không được dài quá 1000 ký tự.`);
  try {
    const url = new URL(trimmed);
    if (url.protocol !== 'https:' || url.username || url.password) throw new Error('invalid');
    return url.href;
  } catch {
    throw new AppError(400, `${label} phải là liên kết HTTPS hợp lệ.`);
  }
}

router.patch('/profile/storefront', asyncHandler(async (req, res) => {
  const description = req.body.description == null ? '' : String(req.body.description).trim();
  if (description.length > 1000) throw new AppError(400, 'Mô tả gian hàng tối đa 1000 ký tự.');
  const logoUrl = optionalHttpsUrl(req.body.logo_url, 'Logo');
  const coverImageUrl = optionalHttpsUrl(req.body.cover_image_url, 'Ảnh bìa');
  const [result] = await pool.query(
    'UPDATE seller_profiles SET description = ?, logo_url = ?, cover_image_url = ? WHERE user_id = ?',
    [description || null, logoUrl, coverImageUrl, req.user.id],
  );
  if (!result.affectedRows) throw new AppError(404, 'Không tìm thấy hồ sơ gian hàng.');
  const [[storefront]] = await pool.query(
    'SELECT farm_name, farm_address, description, logo_url, cover_image_url, created_at FROM seller_profiles WHERE user_id = ?',
    [req.user.id],
  );
  res.json({ message: 'Đã cập nhật hồ sơ công khai gian hàng.', storefront });
}));

router.patch('/profile', asyncHandler(async (req, res) => {
  const identityChanged = ['citizen_id', 'citizen_card_date', 'id_card_front_url', 'id_card_back_url']
    .some(field => req.body[field] != null);
  const identity = identityChanged ? parseSellerIdentityDocuments(req.body) : null;
  const farmName = req.body.farm_name ? String(req.body.farm_name).trim() : null;
  const farmAddress = req.body.farm_address ? String(req.body.farm_address).trim() : null;

  if (farmName && (farmName.length < 2 || farmName.length > 180)) {
    throw new AppError(400, 'Tên gian hàng cần từ 2 đến 180 ký tự');
  }
  if (farmAddress && (farmAddress.length < 5 || farmAddress.length > 500)) {
    throw new AppError(400, 'Địa chỉ nông trại cần từ 5 đến 500 ký tự');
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
      [farmName, farmAddress, identity ? encryptSensitive(identity.citizenId) : null,
        identity?.citizenCardDate || null, identity ? encryptSensitive(identity.idCardFrontUrl) : null,
        identity ? encryptSensitive(identity.idCardBackUrl) : null, req.user.id]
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
    res.set('Cache-Control', 'private, no-store').json({ message: 'Đã gửi lại hồ sơ thành công', profile: {
      ...updated, citizen_id: decryptSensitive(updated.citizen_id),
      id_card_front_url: decryptSensitive(updated.id_card_front_url), id_card_back_url: decryptSensitive(updated.id_card_back_url),
    } });
  } catch (err) {
    await conn.rollback();
    throw err;
  } finally {
    conn.release();
  }
}));

router.get('/food-safety-certificate', asyncHandler(async (req, res) => {
  const [[cert]] = await pool.query(
    `SELECT id, seller_id, file_name, mime_type, file_size, document_kind, certificate_number, issued_by, issued_at,
            expires_at, exemption_basis, status, review_note, reviewed_at, created_at, updated_at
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
    .send(decryptBuffer(cert.file_data));
}));

router.post('/food-safety-certificate/upload-url', asyncHandler(async (req, res) => {
  const upload = await createDirectUpload({
    purpose: 'store-certificate', userId: Number(req.user.id),
    mimeType: String(req.body.mime_type || ''), size: Number(req.body.size),
    maxBytes: MAX_CERT_BYTES, allowedMimes: new Set(Object.keys(ALLOWED_MIMES)),
  });
  res.json(upload);
}));

router.put('/food-safety-certificate', asyncHandler(async (req, res) => {
  let parsed;
  let pendingKey;
  if (req.body.upload_id) {
    const pending = await readDirectUpload({
      purpose: 'store-certificate', userId: Number(req.user.id), uploadId: req.body.upload_id,
      mimeType: String(req.body.mime_type || ''), expectedSize: Number(req.body.size),
      maxBytes: MAX_CERT_BYTES, allowedMimes: new Set(Object.keys(ALLOWED_MIMES)),
      validate: buffer => matchesMagicBytes(String(req.body.mime_type || ''), buffer),
    });
    pendingKey = pending.key;
    parsed = parseCertificateBuffer(pending.buffer, pending.mimeType, req.body.file_name);
  } else {
    parsed = parseCertificateDataUrl(req.body.file_data, req.body.file_name);
  }
  const documentKind = req.body.document_kind === 'exemption' ? 'exemption' : 'certificate';
  const certificateNumber = typeof req.body.certificate_number === 'string' ? req.body.certificate_number.trim() : '';
  const issuedBy = typeof req.body.issued_by === 'string' ? req.body.issued_by.trim() : '';
  const issuedAt = typeof req.body.issued_at === 'string' ? req.body.issued_at.trim() : '';
  const expiresAt = typeof req.body.expires_at === 'string' ? req.body.expires_at.trim() : '';
  const exemptionBasis = typeof req.body.exemption_basis === 'string' ? req.body.exemption_basis.trim() : '';
  const validDate = value => !value || (/^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(`${value}T00:00:00Z`)) && new Date(`${value}T00:00:00Z`).toISOString().slice(0, 10) === value);
  if (documentKind === 'certificate' && (certificateNumber.length < 2 || certificateNumber.length > 120 || issuedBy.length < 2 || issuedBy.length > 180 || !validDate(issuedAt) || !issuedAt || !validDate(expiresAt) || (expiresAt && expiresAt < issuedAt))) {
    throw new AppError(400, 'Nhập số giấy chứng nhận, cơ quan cấp, ngày cấp hợp lệ và ngày hết hạn nếu có.');
  }
  if (documentKind === 'exemption' && (exemptionBasis.length < 10 || exemptionBasis.length > 1000)) {
    throw new AppError(400, 'Nêu căn cứ miễn giấy chứng nhận từ 10 đến 1000 ký tự và tải lên tài liệu chứng minh.');
  }
  await pool.query(
    `INSERT INTO seller_food_safety_certificates (seller_id, file_name, mime_type, file_size, file_data, document_kind,
       certificate_number, issued_by, issued_at, expires_at, exemption_basis, status, review_note, reviewed_by, reviewed_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', NULL, NULL, NULL)
     ON DUPLICATE KEY UPDATE
       file_name = VALUES(file_name),
       mime_type = VALUES(mime_type),
       file_size = VALUES(file_size),
       file_data = VALUES(file_data),
       document_kind = VALUES(document_kind),
       certificate_number = VALUES(certificate_number),
       issued_by = VALUES(issued_by),
       issued_at = VALUES(issued_at),
       expires_at = VALUES(expires_at),
       exemption_basis = VALUES(exemption_basis),
       status = 'pending',
       review_note = NULL,
       reviewed_by = NULL,
       reviewed_at = NULL`,
    [req.user.id, parsed.fileName, parsed.mimeType, parsed.fileSize, encryptBuffer(parsed.buffer), documentKind,
      documentKind === 'certificate' ? certificateNumber : null,
      documentKind === 'certificate' ? issuedBy : null,
      documentKind === 'certificate' ? issuedAt : null,
      documentKind === 'certificate' && expiresAt ? expiresAt : null,
      documentKind === 'exemption' ? exemptionBasis : null],
  );
  if (pendingKey) await deleteDirectUpload(pendingKey).catch(() => {});
  const [[saved]] = await pool.query(
    `SELECT id, seller_id, file_name, mime_type, file_size, document_kind, certificate_number, issued_by, issued_at,
            expires_at, exemption_basis, status, review_note, reviewed_at, created_at, updated_at
     FROM seller_food_safety_certificates WHERE seller_id = ?`,
    [req.user.id],
  );
  res.json(saved);
}));

module.exports = router;
