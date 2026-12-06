const router = require('express').Router();
const pool = require('../db');
const { auth, allowRoles, requireApprovedSeller } = require('../middleware');
const AppError = require('../lib/AppError');
const asyncHandler = require('../lib/asyncHandler');
const { positiveInt } = require('../lib/validate');
const { parseOptionalJpeg } = require('../lib/jpeg');
const { findProductVideoFile } = require('../lib/videoFile');

function validateVideoUrl(value) {
  if (value == null || value === '') return null;
  if (typeof value === 'string' && value.length <= 2000) {
    try {
      const url = new URL(value.trim());
      if (url.protocol === 'https:' && !url.username && !url.password && /\.mp4$/i.test(url.pathname) && url.href.length <= 2000) {
        return url.href;
      }
    } catch {
      // Return a validation error for malformed URLs.
    }
  }
  throw new AppError(400, 'Hãy nhập liên kết HTTPS trực tiếp đến tệp MP4.');
}

router.get('/', asyncHandler(async (req, res) => {
  const where = ['p.is_active = 1', "(p.seller_id IS NULL OR EXISTS (SELECT 1 FROM seller_profiles sp JOIN users shop_user ON shop_user.id = sp.user_id AND shop_user.role = 'seller' WHERE sp.user_id = p.seller_id AND sp.status = 'approved'))"];
  const params = [];
  if (req.query.sellerId !== undefined) {
    where.push('p.seller_id = ?');
    params.push(positiveInt(req.query.sellerId, 'seller_id'));
  }
  if (req.query.includeVariants === '1') {
    where.push('(p.variant_parent_id IS NULL OR EXISTS (SELECT 1 FROM products base WHERE base.id = p.variant_parent_id AND base.is_active = 1))');
  } else {
    where.push('p.variant_parent_id IS NULL');
  }
  if (req.query.search) {
    where.push('(p.name LIKE ? OR p.description LIKE ? OR p.farmer_name LIKE ?)');
    params.push(...Array(3).fill(`%${req.query.search}%`));
  }
  if (req.query.origin) { where.push('p.origin LIKE ?'); params.push(`%${req.query.origin}%`); }
  if (req.query.category) { where.push('c.slug = ?'); params.push(String(req.query.category)); }
  if (req.query.certification) { where.push('p.certification = ?'); params.push(String(req.query.certification)); }
  for (const key of ['minPrice', 'maxPrice']) {
    if (req.query[key] !== undefined && req.query[key] !== '') {
      const value = Number(req.query[key]);
      if (!Number.isFinite(value) || value < 0) throw new AppError(400, `${key} không hợp lệ`);
      where.push(key === 'minPrice' ? 'p.price >= ?' : 'p.price <= ?');
      params.push(value);
    }
  }
  const order = ({ price_asc: 'p.price ASC', price_desc: 'p.price DESC', name: 'p.name ASC' })[req.query.sort] || 'p.created_at DESC';
  const [rows] = await pool.query(
    `SELECT p.*, c.name category_name, c.slug category_slug,
      fsc.status AS food_safety_status,
      COALESCE(AVG(r.rating), 0) rating, COUNT(r.id) reviews,
      (SELECT COUNT(*) FROM product_photos ph WHERE ph.product_id = COALESCE(p.variant_parent_id, p.id)) AS photo_count,
      EXISTS (SELECT 1 FROM products v WHERE v.variant_parent_id = p.id AND v.is_active = 1 AND v.stock > 0) AS has_available_variants
     FROM products p LEFT JOIN categories c ON c.id = p.category_id
     LEFT JOIN seller_food_safety_certificates fsc ON fsc.seller_id = p.seller_id
     LEFT JOIN reviews r ON r.product_id = p.id OR r.product_id IN (SELECT v.id FROM products v WHERE v.variant_parent_id = p.id)
     WHERE ${where.join(' AND ')} GROUP BY p.id ORDER BY ${order}`,
    params,
  );
  res.json(rows);
}));

router.get('/:id/photos/:position', asyncHandler(async (req, res) => {
  const productId = positiveInt(req.params.id, 'product_id');
  const position = positiveInt(req.params.position, 'position');
  const [[photo]] = await pool.query(
    `SELECT ph.jpeg FROM product_photos ph JOIN products p ON p.id = ph.product_id
     WHERE ph.product_id = ? AND ph.position = ? AND p.is_active = 1
       AND (p.seller_id IS NULL OR EXISTS (
         SELECT 1 FROM seller_profiles sp JOIN users shop_user ON shop_user.id = sp.user_id AND shop_user.role = 'seller' WHERE sp.user_id = p.seller_id AND sp.status = 'approved'
       ))`, [productId, position],
  );
  if (!photo) throw new AppError(404, 'Không tìm thấy ảnh sản phẩm.');
  res.type('image/jpeg').set('Cache-Control', 'no-cache').send(photo.jpeg);
}));

router.get('/:id/video', asyncHandler(async (req, res) => {
  const productId = positiveInt(req.params.id, 'id');
  const [[product]] = await pool.query(
    `SELECT p.video_url FROM products p WHERE p.id = ? AND p.is_active = 1
     AND (p.variant_parent_id IS NULL OR EXISTS (SELECT 1 FROM products base WHERE base.id = p.variant_parent_id AND base.is_active = 1))
     AND (p.seller_id IS NULL OR EXISTS (SELECT 1 FROM seller_profiles sp JOIN users shop_user ON shop_user.id = sp.user_id AND shop_user.role = 'seller' WHERE sp.user_id = p.seller_id AND sp.status = 'approved'))`,
    [productId],
  );
  if (product?.video_url === `/api/products/${productId}/video`) {
    const file = await findProductVideoFile(productId);
    if (!file) throw new AppError(404, 'Không tìm thấy video sản phẩm.');
    return res.type(file.mimeType).set('X-Content-Type-Options', 'nosniff').sendFile(file.filePath);
  }
  if (product?.video_url !== `/products/${productId}/video`) throw new AppError(404, 'Không tìm thấy video sản phẩm.');
  const [[video]] = await pool.query(
    `SELECT v.mp4 FROM product_videos v JOIN products p ON p.id = v.product_id
     WHERE p.id = ? AND p.is_active = 1 AND p.video_url = ?
       AND (p.variant_parent_id IS NULL OR EXISTS (SELECT 1 FROM products base WHERE base.id = p.variant_parent_id AND base.is_active = 1))
       AND (p.seller_id IS NULL OR EXISTS (SELECT 1 FROM seller_profiles sp JOIN users shop_user ON shop_user.id = sp.user_id AND shop_user.role = 'seller' WHERE sp.user_id = p.seller_id AND sp.status = 'approved'))`,
    [productId, `/products/${productId}/video`],
  );
  if (!video) throw new AppError(404, 'Không tìm thấy video sản phẩm.');
  const size = video.mp4.length;
  const range = req.range(size);
  res.type('video/mp4').set({ 'Accept-Ranges': 'bytes', 'Cache-Control': 'no-cache', 'X-Content-Type-Options': 'nosniff' });
  if (range === -1) return res.status(416).set('Content-Range', `bytes */${size}`).end();
  if (Array.isArray(range) && range.type === 'bytes' && range.length === 1) {
    const [{ start, end }] = range;
    return res.status(206).set('Content-Range', `bytes ${start}-${end}/${size}`).send(video.mp4.subarray(start, end + 1));
  }
  res.send(video.mp4);
}));

router.get('/:id', asyncHandler(async (req, res) => {
  const id = positiveInt(req.params.id, 'id');
  const [[product]] = await pool.query(
    `SELECT p.*, c.name category_name, c.slug category_slug,
      fsc.status AS food_safety_status,
      COALESCE(AVG(r.rating), 0) rating, COUNT(r.id) reviews,
      (SELECT COUNT(*) FROM product_photos ph WHERE ph.product_id = COALESCE(p.variant_parent_id, p.id)) AS photo_count,
      EXISTS (SELECT 1 FROM products v WHERE v.variant_parent_id = p.id AND v.is_active = 1 AND v.stock > 0) AS has_available_variants
     FROM products p LEFT JOIN categories c ON c.id = p.category_id
     LEFT JOIN seller_food_safety_certificates fsc ON fsc.seller_id = p.seller_id
     LEFT JOIN reviews r ON r.product_id = p.id OR r.product_id IN (SELECT v.id FROM products v WHERE v.variant_parent_id = p.id)
     WHERE p.id = ? AND p.is_active = 1
       AND (p.variant_parent_id IS NULL OR EXISTS (SELECT 1 FROM products base WHERE base.id = p.variant_parent_id AND base.is_active = 1))
       AND (p.seller_id IS NULL OR EXISTS (SELECT 1 FROM seller_profiles sp JOIN users shop_user ON shop_user.id = sp.user_id AND shop_user.role = 'seller' WHERE sp.user_id = p.seller_id AND sp.status = 'approved'))
     GROUP BY p.id`, [id]);
  if (!product) throw new AppError(404, 'Không tìm thấy sản phẩm');
  const [variants] = await pool.query(
    'SELECT id, name, price, unit, stock, variant_label FROM products WHERE variant_parent_id = ? AND is_active = 1 ORDER BY id',
    [id],
  );
  res.json({ ...product, variants });
}));

async function generateNextProductCode(conn) {
  await conn.query('INSERT IGNORE INTO product_code_seq (id, next_val) VALUES (1, 1)');
  const [[seq]] = await conn.query('SELECT next_val FROM product_code_seq WHERE id = 1 FOR UPDATE');
  const nextNum = Number(seq?.next_val || 1);
  await conn.query('UPDATE product_code_seq SET next_val = ? WHERE id = 1', [nextNum + 1]);
  return `AGRI-${String(nextNum).padStart(6, '0')}`;
}

router.post('/', auth(), allowRoles('seller', 'admin', 'manager'), requireApprovedSeller, asyncHandler(async (req, res) => {
  const p = req.body;
  if (req.user.role === 'seller') {
    const [[seller]] = await pool.query('SELECT status FROM seller_profiles WHERE user_id = ?', [req.user.id]);
    if (!seller || seller.status !== 'approved') throw new AppError(403, 'Gian hàng cần được quản trị viên duyệt trước khi đăng sản phẩm');
  }
  const name = String(p.name || '').trim();
  const price = Number(p.price);
  const stock = Number(p.stock);
  if (name.length < 2 || name.length > 180 || !Number.isFinite(price) || price <= 0 || !Number.isInteger(stock) || stock < 0) {
    throw new AppError(400, 'Tên, giá và tồn kho sản phẩm không hợp lệ');
  }
  const slug = String(p.slug || name.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/đ/g, 'd').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')).slice(0, 200);
  const sellerId = req.user.role === 'seller' ? req.user.id : (p.seller_id || null);

  let photoBuffers = [];
  if (p.photos !== undefined || req.user.role === 'seller') {
    if (!Array.isArray(p.photos) || p.photos.length < 2 || p.photos.length > 4) {
      throw new AppError(400, 'Sản phẩm cần từ 2 đến 4 hình ảnh hợp lệ.');
    }
    photoBuffers = p.photos.map(image => {
      const jpegPrefix = 'data:image/jpeg;base64,';
      // Support product forms that were open before the upload format changed.
      const payload = typeof image === 'string' && image.startsWith(jpegPrefix)
        ? { mimeType: 'image/jpeg', data: image.slice(jpegPrefix.length) }
        : image;
      const parsed = parseOptionalJpeg(payload);
      if (!parsed) throw new AppError(400, 'Hình ảnh sản phẩm không hợp lệ.');
      return Buffer.from(parsed.data, 'base64');
    });
    if (photoBuffers.reduce((sum, b) => sum + b.length, 0) > 8 * 1024 * 1024) {
      throw new AppError(413, 'Tổng dung lượng hình ảnh tối đa 8 MB.');
    }
  }

  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const productCode = await generateNextProductCode(conn);
    const farmerName = sellerId
      ? (await conn.query('SELECT farm_name FROM seller_profiles WHERE user_id = ?', [sellerId]))[0][0]?.farm_name || req.user.name
      : String(p.farmer_name || '').trim();
    const [result] = await conn.query(
      `INSERT INTO products(category_id,name,slug,description,price,unit,stock,origin,farmer_name,image_url,
        traceability_code,seller_id,certification,region,harvest_date,storage_condition,video_url)
       VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      [p.category_id || null, name, slug, String(p.description || '').slice(0, 5000), price,
        String(p.unit || 'kg').slice(0, 40), stock, String(p.origin || '').slice(0, 160), farmerName,
        String(p.image_url || '').slice(0, 2000), productCode, sellerId,
        p.certification || null, p.region || null, p.harvest_date || null, p.storage_condition || null, validateVideoUrl(p.video_url)],
    );
    const productId = result.insertId;
    if (photoBuffers.length) {
      for (let i = 0; i < photoBuffers.length; i += 1) {
        await conn.query(
          'INSERT INTO product_photos(product_id, position, jpeg) VALUES (?, ?, ?)',
          [productId, i + 1, photoBuffers[i]],
        );
      }
      if (!String(p.image_url || '').trim()) {
        await conn.query('UPDATE products SET image_url = ? WHERE id = ?', [`/api/products/${productId}/photos/1`, productId]);
      }
    }
    await conn.commit();
    res.status(201).json({ id: productId, traceability_code: productCode });
  } catch (error) {
    await conn.rollback();
    throw error;
  } finally {
    conn.release();
  }
}));

router.patch('/:id', auth(), allowRoles('seller', 'admin', 'manager'), requireApprovedSeller, asyncHandler(async (req, res) => {
  const id = positiveInt(req.params.id, 'id');
  const p = req.body;
  if (req.user.role === 'seller') {
    const [[owned]] = await pool.query('SELECT id FROM products WHERE id = ? AND seller_id = ?', [id, req.user.id]);
    if (!owned) throw new AppError(404, 'Không tìm thấy sản phẩm');
  }
  const allowed = ['category_id', 'name', 'slug', 'description', 'price', 'unit', 'stock', 'origin', 'image_url', 'certification', 'region', 'harvest_date', 'storage_condition', 'video_url'];
  if (p.is_active !== undefined) throw new AppError(403, 'Dùng chức năng kiểm duyệt để đổi trạng thái hiển thị.');
  if (p.video_url !== undefined) p.video_url = validateVideoUrl(p.video_url);
  const keys = allowed.filter((key) => p[key] !== undefined);
  if (!keys.length) throw new AppError(400, 'Không có trường cần cập nhật');
  if (p.price !== undefined && (!Number.isFinite(Number(p.price)) || Number(p.price) <= 0)) throw new AppError(400, 'Giá không hợp lệ');
  if (p.stock !== undefined && (!Number.isInteger(Number(p.stock)) || Number(p.stock) < 0)) throw new AppError(400, 'Tồn kho không hợp lệ');
  await pool.query(`UPDATE products SET ${keys.map((key) => `${key} = ?`).join(', ')} WHERE id = ?`, [...keys.map((key) => p[key]), id]);
  res.json({ message: 'Đã cập nhật sản phẩm' });
}));

router.delete('/:id', auth(), allowRoles('seller', 'admin'), requireApprovedSeller, asyncHandler(async (req, res) => {
  const id = positiveInt(req.params.id, 'id');
  const params = req.user.role === 'seller' ? [id, req.user.id] : [id];
  const [result] = await pool.query(`UPDATE products SET is_active = 0 WHERE id = ?${req.user.role === 'seller' ? ' AND seller_id = ?' : ''}`, params);
  if (!result.affectedRows) throw new AppError(404, 'Không tìm thấy sản phẩm');
  res.json({ message: 'Đã ẩn sản phẩm' });
}));

module.exports = router;
