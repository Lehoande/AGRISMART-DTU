const router = require('express').Router();
const pool = require('../db');
const { auth, allowRoles, requireApprovedSeller, BUYER_ROLES } = require('../middleware');
const AppError = require('../lib/AppError');
const asyncHandler = require('../lib/asyncHandler');
const { positiveInt } = require('../lib/validate');
const { parseOptionalJpeg } = require('../lib/jpeg');
const { findProductVideoFile } = require('../lib/videoFile');
const { publicFoodSafetyEligibility } = require('../lib/productFoodSafety');
const { createOpeningBatch, setProductStock } = require('../services/productBatchInventory');
const { notifyUser } = require('../services/notificationService');
const { writePrivateFile, readPrivateFile, deletePrivateFile } = require('../services/privateFileStore');
const { readDirectUpload, deleteDirectUpload } = require('../services/directUploads');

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
  const where = ['p.is_active = 1', publicFoodSafetyEligibility('p'), "(p.seller_id IS NULL OR EXISTS (SELECT 1 FROM seller_profiles sp JOIN users shop_user ON shop_user.id = sp.user_id AND shop_user.role = 'seller' WHERE sp.user_id = p.seller_id AND sp.status = 'approved'))"];
  const params = [];
  if (req.query.sellerId !== undefined) {
    where.push('p.seller_id = ?');
    params.push(positiveInt(req.query.sellerId, 'seller_id'));
  }
  if (req.query.ids !== undefined) {
    const ids = String(req.query.ids).split(',').filter(Boolean).map(value => positiveInt(value, 'product_id'));
    if (!ids.length || ids.length > 100) throw new AppError(400, 'Danh sách sản phẩm yêu cầu không hợp lệ.');
    where.push('p.id IN (?)');
    params.push(ids);
  }
  if (req.query.includeVariants === '1') {
    where.push('(p.variant_parent_id IS NULL OR EXISTS (SELECT 1 FROM products base WHERE base.id = p.variant_parent_id AND base.is_active = 1))');
  } else {
    where.push('p.variant_parent_id IS NULL');
  }
  if (req.query.search !== undefined) {
    const search = String(req.query.search).trim().slice(0, 100);
    if (search) {
      // Search the product name only. Searching descriptions and seller text can
      // return unrelated products for short queries such as "cam".
      const escapedSearch = search.replace(/[!%_]/g, '!$&');
      where.push("p.name LIKE ? ESCAPE '!' ");
      params.push(`%${escapedSearch}%`);
    }
  }
  if (req.query.origin) { where.push('p.origin LIKE ?'); params.push(`%${req.query.origin}%`); }
  if (req.query.category) { where.push('c.slug = ?'); params.push(String(req.query.category).slice(0, 120)); }
  const certificationValues = ['organic', 'vietgap', 'ocop', 'globalgap'];
  if (req.query.certification) {
    const certification = String(req.query.certification).trim().toLowerCase();
    if (!certificationValues.includes(certification)) throw new AppError(400, 'Chứng nhận lọc không hợp lệ.');
    where.push('LOWER(TRIM(p.certification)) = ?');
    params.push(certification);
  }
  if (req.query.certifications !== undefined) {
    const certifications = [...new Set(String(req.query.certifications).split(',').map(value => value.trim().toLowerCase()).filter(Boolean))];
    if (certifications.length > certificationValues.length || certifications.some(value => !certificationValues.includes(value))) {
      throw new AppError(400, 'Danh sách chứng nhận lọc không hợp lệ.');
    }
    if (certifications.length) {
      where.push('LOWER(TRIM(p.certification)) IN (?)');
      params.push(certifications);
    }
  }
  if (req.query.regions !== undefined) {
    const regions = [...new Set(String(req.query.regions).split(',').map(value => value.trim()).filter(Boolean))];
    if (regions.length > 10 || regions.some(value => value.length > 120)) throw new AppError(400, 'Danh sách vùng miền lọc không hợp lệ.');
    if (regions.length) {
      where.push("TRIM(COALESCE(NULLIF(p.region, ''), NULLIF(p.origin, ''))) IN (?)");
      params.push(regions);
    }
  }
  for (const key of ['minPrice', 'maxPrice']) {
    if (req.query[key] !== undefined && req.query[key] !== '') {
      const value = Number(req.query[key]);
      if (!Number.isFinite(value) || value < 0) throw new AppError(400, `${key} không hợp lệ`);
      where.push(key === 'minPrice' ? 'p.price >= ?' : 'p.price <= ?');
      params.push(value);
    }
  }
  const order = ({ price_asc: 'p.price ASC', price_desc: 'p.price DESC', name: 'p.name ASC', popular: 'reviews DESC, p.created_at DESC' })[req.query.sort] || 'p.created_at DESC';
  const paginated = req.query.limit !== undefined || req.query.offset !== undefined;
  const limit = paginated ? Number(req.query.limit ?? 24) : null;
  const offset = paginated ? Number(req.query.offset ?? 0) : null;
  if (paginated && (!Number.isInteger(limit) || limit < 1 || limit > 50
    || !Number.isInteger(offset) || offset < 0 || offset > 1000000)) {
    throw new AppError(400, 'Phân trang sản phẩm không hợp lệ.');
  }
  let pageIds = null;
  let hasMore = false;
  if (paginated) {
    const [candidates] = await pool.query(
      `SELECT p.id, COALESCE(AVG(r.rating), 0) rating, COUNT(r.id) reviews
       FROM products p LEFT JOIN categories c ON c.id = p.category_id
       LEFT JOIN reviews r ON r.product_id = p.id OR r.product_id IN (SELECT v.id FROM products v WHERE v.variant_parent_id = p.id)
       WHERE ${where.join(' AND ')} GROUP BY p.id ORDER BY ${order}, p.id DESC LIMIT ? OFFSET ?`,
      [...params, limit + 1, offset],
    );
    hasMore = candidates.length > limit;
    pageIds = candidates.slice(0, limit).map(row => row.id);
    if (!pageIds.length) {
      res.set('X-Has-More', 'false').set('Access-Control-Expose-Headers', 'X-Has-More');
      return res.json([]);
    }
  }
  const [rows] = await pool.query(
    `SELECT p.*, c.name category_name, c.slug category_slug,
      fsc.status AS food_safety_status,
      (SELECT pc.status FROM product_food_safety_certificates pc WHERE pc.product_id = COALESCE(p.variant_parent_id, p.id) LIMIT 1) AS product_food_safety_status,
      COALESCE(AVG(r.rating), 0) rating, COUNT(r.id) reviews,
      (SELECT COALESCE(SUM(oi.quantity), 0) FROM order_items oi
       JOIN orders sold_order ON sold_order.id = oi.order_id
       JOIN products sold_product ON sold_product.id = oi.product_id
       WHERE (sold_product.id = p.id OR sold_product.variant_parent_id = p.id)
         AND sold_order.status IN ('confirmed','shipping','completed')) AS sold_count,
      (SELECT COUNT(*) FROM product_photos ph WHERE ph.product_id = COALESCE(p.variant_parent_id, p.id)) AS photo_count,
      EXISTS (SELECT 1 FROM products v WHERE v.variant_parent_id = p.id AND v.is_active = 1 AND v.stock > 0) AS has_available_variants,
      EXISTS (SELECT 1 FROM products v WHERE v.variant_parent_id = p.id AND v.is_active = 1) AS has_variants
     FROM products p LEFT JOIN categories c ON c.id = p.category_id
     LEFT JOIN seller_food_safety_certificates fsc ON fsc.seller_id = p.seller_id
     LEFT JOIN reviews r ON r.product_id = p.id OR r.product_id IN (SELECT v.id FROM products v WHERE v.variant_parent_id = p.id)
     WHERE ${paginated ? 'p.id IN (?)' : where.join(' AND ')} GROUP BY p.id ORDER BY ${order}, p.id DESC`,
    paginated ? [pageIds] : params,
  );
  if (!paginated) return res.json(rows);
  const rowById = new Map(rows.map(row => [String(row.id), row]));
  const orderedRows = pageIds.map(id => rowById.get(String(id))).filter(Boolean);
  res.set('X-Has-More', String(hasMore)).set('Access-Control-Expose-Headers', 'X-Has-More');
  res.json(orderedRows);
}));

router.get('/filters', asyncHandler(async (_req, res) => {
  const [[rows], [categoryRows]] = await Promise.all([pool.query(
    `SELECT DISTINCT TRIM(COALESCE(NULLIF(p.region, ''), NULLIF(p.origin, ''))) AS region
     FROM products p WHERE p.is_active = 1 AND ${publicFoodSafetyEligibility('p')} AND TRIM(COALESCE(NULLIF(p.region, ''), NULLIF(p.origin, ''))) <> ''
       AND (p.seller_id IS NULL OR EXISTS (SELECT 1 FROM seller_profiles sp JOIN users shop_user ON shop_user.id = sp.user_id AND shop_user.role = 'seller' WHERE sp.user_id = p.seller_id AND sp.status = 'approved'))
     ORDER BY region`,
  ), pool.query(
    `SELECT c.slug, COUNT(DISTINCT p.id) AS product_count
     FROM products p JOIN categories c ON c.id = p.category_id
     WHERE p.is_active = 1 AND p.variant_parent_id IS NULL AND ${publicFoodSafetyEligibility('p')}
       AND (p.seller_id IS NULL OR EXISTS (SELECT 1 FROM seller_profiles sp JOIN users shop_user ON shop_user.id = sp.user_id AND shop_user.role = 'seller' WHERE sp.user_id = p.seller_id AND sp.status = 'approved'))
     GROUP BY c.slug`,
  )]);
  res.json({
    regions: rows.map(row => row.region),
    categoryCounts: Object.fromEntries(categoryRows.map(row => [row.slug, Number(row.product_count)])),
  });
}));

router.post('/:id/reports', auth(), allowRoles(...BUYER_ROLES), asyncHandler(async (req, res) => {
  const productId = positiveInt(req.params.id, 'product_id');
  const reasons = ['Sai nguồn gốc', 'Chứng nhận không chính xác', 'Giá hoặc quy cách sai', 'Ảnh không đúng sản phẩm', 'Thông tin khác'];
  const reason = String(req.body.reason || '').trim();
  const details = typeof req.body.details === 'string' ? req.body.details.trim().slice(0, 1000) : '';
  if (!reasons.includes(reason)) throw new AppError(400, 'Vui lòng chọn lý do báo cáo hợp lệ.');
  if (details.length > 0 && details.length < 10) throw new AppError(400, 'Mô tả thêm cần ít nhất 10 ký tự.');
  const [[product]] = await pool.query(`SELECT id FROM products p WHERE id = ? AND p.is_active = 1 AND ${publicFoodSafetyEligibility('p')}`, [productId]);
  if (!product) throw new AppError(404, 'Không tìm thấy sản phẩm đang bán.');
  const [[existing]] = await pool.query(
    "SELECT id FROM product_content_reports WHERE user_id = ? AND product_id = ? AND reason = ? AND status = 'pending' LIMIT 1",
    [req.user.id, productId, reason],
  );
  if (existing) return res.json({ id: existing.id, status: 'pending', duplicate: true });
  const [result] = await pool.query(
    'INSERT INTO product_content_reports (user_id, product_id, reason, details) VALUES (?, ?, ?, ?)',
    [req.user.id, productId, reason, details || null],
  );
  res.status(201).json({ id: result.insertId, status: 'pending' });
}));

router.get('/:id/photos/:position', asyncHandler(async (req, res) => {
  const productId = positiveInt(req.params.id, 'product_id');
  const position = positiveInt(req.params.position, 'position');
  const [[photo]] = await pool.query(
    `SELECT ph.jpeg, ph.storage_key FROM product_photos ph JOIN products p ON p.id = ph.product_id
     WHERE ph.product_id = ? AND ph.position = ? AND p.is_active = 1 AND ${publicFoodSafetyEligibility('p')}
       AND (p.seller_id IS NULL OR EXISTS (
         SELECT 1 FROM seller_profiles sp JOIN users shop_user ON shop_user.id = sp.user_id AND shop_user.role = 'seller' WHERE sp.user_id = p.seller_id AND sp.status = 'approved'
       ))`, [productId, position],
  );
  if (!photo) throw new AppError(404, 'Không tìm thấy ảnh sản phẩm.');
  let image = photo.jpeg;
  if (photo.storage_key) {
    try { image = await readPrivateFile(photo.storage_key); }
    catch (error) {
      if (error.code === 'ENOENT') throw new AppError(404, 'Không tìm thấy tệp ảnh sản phẩm.');
      throw error;
    }
  }
  if (!image) throw new AppError(404, 'Không tìm thấy ảnh sản phẩm.');
  res.type('image/jpeg').set('Cache-Control', 'private, no-cache').set('X-Content-Type-Options', 'nosniff').send(image);
}));

router.get('/:id/video', asyncHandler(async (req, res) => {
  const productId = positiveInt(req.params.id, 'id');
  const [[product]] = await pool.query(
    `SELECT p.video_url FROM products p WHERE p.id = ? AND p.is_active = 1 AND ${publicFoodSafetyEligibility('p')}
     AND (p.variant_parent_id IS NULL OR EXISTS (SELECT 1 FROM products base WHERE base.id = p.variant_parent_id AND base.is_active = 1))
     AND (p.seller_id IS NULL OR EXISTS (SELECT 1 FROM seller_profiles sp JOIN users shop_user ON shop_user.id = sp.user_id AND shop_user.role = 'seller' WHERE sp.user_id = p.seller_id AND sp.status = 'approved'))`,
    [productId],
  );
  if (product?.video_url === `/api/products/${productId}/video`) {
    const file = await findProductVideoFile(productId);
    if (!file) throw new AppError(404, 'Không tìm thấy video sản phẩm.');
    const size = file.size;
    const range = req.range(size);
    res.type(file.mimeType).set({
      'Accept-Ranges': 'bytes',
      'Cache-Control': 'private, no-cache',
      'X-Content-Type-Options': 'nosniff',
    });
    if (range === -1) return res.status(416).set('Content-Range', `bytes */${size}`).end();
    if (Array.isArray(range) && range.type === 'bytes' && range.length === 1) {
      const [{ start, end }] = range;
      return res.status(206)
        .set({ 'Content-Range': `bytes ${start}-${end}/${size}`, 'Content-Length': String(end - start + 1) })
        .send(file.buffer.subarray(start, end + 1));
    }
    return res.set('Content-Length', String(size)).send(file.buffer);
  }
  if (product?.video_url !== `/products/${productId}/video`) throw new AppError(404, 'Không tìm thấy video sản phẩm.');
  const [[video]] = await pool.query(
    `SELECT v.mp4 FROM product_videos v JOIN products p ON p.id = v.product_id
     WHERE p.id = ? AND p.is_active = 1 AND p.video_url = ? AND ${publicFoodSafetyEligibility('p')}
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
      (SELECT pc.status FROM product_food_safety_certificates pc WHERE pc.product_id = COALESCE(p.variant_parent_id, p.id) LIMIT 1) AS product_food_safety_status,
      COALESCE(AVG(r.rating), 0) rating, COUNT(r.id) reviews,
      (SELECT COUNT(*) FROM product_photos ph WHERE ph.product_id = COALESCE(p.variant_parent_id, p.id)) AS photo_count,
      EXISTS (SELECT 1 FROM products v WHERE v.variant_parent_id = p.id AND v.is_active = 1 AND v.stock > 0) AS has_available_variants,
      EXISTS (SELECT 1 FROM products v WHERE v.variant_parent_id = p.id AND v.is_active = 1) AS has_variants
     FROM products p LEFT JOIN categories c ON c.id = p.category_id
     LEFT JOIN seller_food_safety_certificates fsc ON fsc.seller_id = p.seller_id
     LEFT JOIN reviews r ON r.product_id = p.id OR r.product_id IN (SELECT v.id FROM products v WHERE v.variant_parent_id = p.id)
     WHERE p.id = ? AND p.is_active = 1
       AND (p.variant_parent_id IS NULL OR EXISTS (SELECT 1 FROM products base WHERE base.id = p.variant_parent_id AND base.is_active = 1))
       AND ${publicFoodSafetyEligibility('p')}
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
  let nextNum = Number(seq?.next_val || 1);
  let code = `AGRI-${String(nextNum).padStart(6, '0')}`;
  // Guard against sequence drift if codes already exist in products.
  while ((await conn.query('SELECT 1 FROM products WHERE traceability_code = ? LIMIT 1', [code]))[0].length > 0) {
    nextNum += 1;
    code = `AGRI-${String(nextNum).padStart(6, '0')}`;
  }
  await conn.query('UPDATE product_code_seq SET next_val = ? WHERE id = 1', [nextNum + 1]);
  return code;
}

async function ensureUniqueSlug(conn, baseSlug) {
  const cleanBase = (baseSlug || `san-pham-${Date.now()}`).slice(0, 180);
  let candidate = cleanBase;
  let suffix = 2;
  while ((await conn.query('SELECT 1 FROM products WHERE slug = ? LIMIT 1', [candidate]))[0].length > 0) {
    const tail = `-${suffix}`;
    candidate = `${cleanBase.slice(0, 200 - tail.length)}${tail}`;
    suffix += 1;
  }
  return candidate;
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
  const sellerSubmission = req.user.role === 'seller';
  const categoryId = p.category_id ? positiveInt(p.category_id, 'category_id') : null;
  const description = String(p.description || '').trim();
  const origin = String(p.origin || '').trim();
  const region = String(p.region || '').trim();
  const harvestDate = String(p.harvest_date || '').trim();
  const storageCondition = String(p.storage_condition || '').trim();
  const unit = String(p.unit || (sellerSubmission ? '' : 'kg')).trim();
  if (name.length < 2 || name.length > 180 || !Number.isFinite(price) || price <= 0 || !Number.isInteger(stock) || stock < 0) {
    throw new AppError(400, 'Tên, giá và tồn kho sản phẩm không hợp lệ');
  }
  if (sellerSubmission) {
    const validHarvestDate = /^\d{4}-\d{2}-\d{2}$/.test(harvestDate)
      && !Number.isNaN(Date.parse(`${harvestDate}T00:00:00Z`))
      && new Date(`${harvestDate}T00:00:00Z`).toISOString().slice(0, 10) === harvestDate
      && harvestDate <= new Date().toISOString().slice(0, 10);
    if (!categoryId || unit.length < 1 || unit.length > 40 || description.length < 10 || description.length > 5000
      || origin.length < 2 || origin.length > 160 || region.length < 2 || region.length > 160
      || !validHarvestDate || storageCondition.length < 3 || storageCondition.length > 255) {
      throw new AppError(400, 'Người bán cần khai báo danh mục, mô tả, nguồn gốc, khu vực, ngày thu hoạch và điều kiện bảo quản hợp lệ.');
    }
    const [[category]] = await pool.query('SELECT id FROM categories WHERE id = ?', [categoryId]);
    if (!category) throw new AppError(400, 'Danh mục sản phẩm không hợp lệ.');
  }
  const slug = String(p.slug || name.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/đ/g, 'd').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')).slice(0, 200);
  const sellerId = sellerSubmission ? req.user.id : (p.seller_id || null);

  let photoBuffers = [];
  const pendingPhotoKeys = [];
  if (p.photos !== undefined || req.user.role === 'seller') {
    if (!Array.isArray(p.photos) || p.photos.length < 2 || p.photos.length > 4) {
      throw new AppError(400, 'Sản phẩm cần từ 2 đến 4 hình ảnh hợp lệ.');
    }
    try {
      for (const image of p.photos) {
        if (image?.upload_id) {
          if (req.user.role !== 'seller') throw new AppError(403, 'Chỉ người bán có thể dùng phiên tải ảnh trực tiếp.');
          const pending = await readDirectUpload({
            purpose: 'product-photo-create', userId: Number(req.user.id), uploadId: image.upload_id,
            mimeType: image.mimeType, expectedSize: Number(image.size), maxBytes: 4 * 1024 * 1024,
            allowedMimes: new Set(['image/jpeg']),
            validate: buffer => buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff,
          });
          photoBuffers.push(pending.buffer);
          pendingPhotoKeys.push(pending.key);
          continue;
        }
        const jpegPrefix = 'data:image/jpeg;base64,';
        // Support product forms that were open before the upload format changed.
        const payload = typeof image === 'string' && image.startsWith(jpegPrefix)
          ? { mimeType: 'image/jpeg', data: image.slice(jpegPrefix.length) }
          : image;
        const parsed = parseOptionalJpeg(payload);
        if (!parsed) throw new AppError(400, 'Hình ảnh sản phẩm không hợp lệ.');
        photoBuffers.push(Buffer.from(parsed.data, 'base64'));
      }
    } catch (error) {
      await Promise.all(pendingPhotoKeys.map(key => deleteDirectUpload(key).catch(() => {})));
      throw error;
    }
    if (photoBuffers.reduce((sum, b) => sum + b.length, 0) > 8 * 1024 * 1024) {
      await Promise.all(pendingPhotoKeys.map(key => deleteDirectUpload(key).catch(() => {})));
      throw new AppError(413, 'Tổng dung lượng hình ảnh tối đa 8 MB.');
    }
  }

  const conn = await pool.getConnection();
  const storedPhotoKeys = [];
  try {
    for (const photo of photoBuffers) storedPhotoKeys.push(await writePrivateFile(photo));
    await conn.beginTransaction();
    const productCode = await generateNextProductCode(conn);
    const uniqueSlug = await ensureUniqueSlug(conn, slug);
    const farmerName = sellerId
      ? (await conn.query('SELECT farm_name FROM seller_profiles WHERE user_id = ?', [sellerId]))[0][0]?.farm_name || req.user.name
      : String(p.farmer_name || '').trim();
    const [result] = await conn.query(
      `INSERT INTO products(category_id,name,slug,description,price,unit,stock,origin,farmer_name,image_url,
        traceability_code,seller_id,certification,region,harvest_date,storage_condition,video_url)
       VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      [categoryId, name, uniqueSlug, description.slice(0, 5000), price,
        unit.slice(0, 40), stock, origin.slice(0, 160), farmerName,
        String(p.image_url || '').slice(0, 2000), productCode, sellerId,
        p.certification || null, region || null, harvestDate || null, storageCondition || null, validateVideoUrl(p.video_url)],
    );
    const productId = result.insertId;
    await createOpeningBatch(conn, {
      productId, sellerId, stock, harvestDate: harvestDate || null,
    });
    if (photoBuffers.length) {
      for (let i = 0; i < storedPhotoKeys.length; i += 1) {
        await conn.query(
          'INSERT INTO product_photos(product_id, position, jpeg, storage_key) VALUES (?, ?, NULL, ?)',
          [productId, i + 1, storedPhotoKeys[i]],
        );
      }
      if (!String(p.image_url || '').trim()) {
        await conn.query('UPDATE products SET image_url = ? WHERE id = ?', [`/api/products/${productId}/photos/1`, productId]);
      }
    }
    await conn.commit();
    await Promise.all(pendingPhotoKeys.map(key => deleteDirectUpload(key).catch(() => {})));
    res.status(201).json({ id: productId, traceability_code: productCode });
  } catch (error) {
    await conn.rollback();
    await Promise.all(storedPhotoKeys.map(key => deletePrivateFile(key).catch(() => {})));
    await Promise.all(pendingPhotoKeys.map(key => deleteDirectUpload(key).catch(() => {})));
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
  const safetyReviewFields = new Set(['category_id', 'name', 'description', 'origin', 'region', 'harvest_date', 'storage_condition']);
  const requiresSafetyReview = req.user.role === 'seller' && keys.some(key => safetyReviewFields.has(key));
  if (requiresSafetyReview) {
    const conn = await pool.getConnection();
    try {
      await conn.beginTransaction();
      const [[product]] = await conn.query('SELECT id FROM products WHERE id = ? AND seller_id = ? FOR UPDATE', [id, req.user.id]);
      if (!product) throw new AppError(404, 'Không tìm thấy sản phẩm');
      const otherKeys = keys.filter(key => key !== 'stock');
      if (otherKeys.length) {
        await conn.query(`UPDATE products SET ${otherKeys.map(key => `${key} = ?`).join(', ')} WHERE id = ?`, [...otherKeys.map(key => p[key]), id]);
      }
      if (p.stock !== undefined) await setProductStock(conn, id, Number(p.stock));
      const [certificate] = await conn.query(
        `UPDATE product_food_safety_certificates SET status = 'rejected', review_note = ?, reviewed_by = NULL, reviewed_at = NULL
         WHERE product_id = ? AND seller_id = ? AND status IN ('pending', 'verified')`,
        ['Thông tin sản phẩm đã thay đổi; hãy gửi minh chứng ATTP khớp với thông tin mới.', id, req.user.id],
      );
      if (certificate.affectedRows) {
        await notifyUser(conn, req.user.id, {
          type: 'product_food_safety_rejected', title: 'Cần gửi lại minh chứng ATTP',
          message: 'Bạn đã thay đổi thông tin sản phẩm. Mặt hàng tạm ẩn đến khi bạn gửi minh chứng ATTP khớp với thông tin mới.',
        });
      }
      await conn.commit();
    } catch (error) {
      await conn.rollback();
      throw error;
    } finally {
      conn.release();
    }
  } else if (p.stock === undefined) {
    await pool.query(`UPDATE products SET ${keys.map((key) => `${key} = ?`).join(', ')} WHERE id = ?`, [...keys.map((key) => p[key]), id]);
  } else {
    const conn = await pool.getConnection();
    try {
      await conn.beginTransaction();
      const [[product]] = await conn.query('SELECT id FROM products WHERE id = ? FOR UPDATE', [id]);
      if (!product) throw new AppError(404, 'Không tìm thấy sản phẩm');
      const otherKeys = keys.filter(key => key !== 'stock');
      if (otherKeys.length) {
        await conn.query(`UPDATE products SET ${otherKeys.map(key => `${key} = ?`).join(', ')} WHERE id = ?`, [...otherKeys.map(key => p[key]), id]);
      }
      await setProductStock(conn, id, Number(p.stock));
      await conn.commit();
    } catch (error) {
      await conn.rollback();
      throw error;
    } finally {
      conn.release();
    }
  }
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
