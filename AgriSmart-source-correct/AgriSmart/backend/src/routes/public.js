const router = require('express').Router();
const jwt = require('jsonwebtoken');
const pool = require('../db');
const AppError = require('../lib/AppError');
const asyncHandler = require('../lib/asyncHandler');
const { positiveInt } = require('../lib/validate');
const { publicFoodSafetyEligibility } = require('../lib/productFoodSafety');

function optionalUserId(req) {
  const header = req.headers.authorization || '';
  if (!header.startsWith('Bearer ')) return null;
  try {
    const payload = jwt.verify(header.slice(7), process.env.JWT_SECRET);
    const id = Number(payload?.id);
    return Number.isInteger(id) && id > 0 ? id : null;
  } catch {
    return null;
  }
}

router.post('/store-visits', asyncHandler(async (req, res) => {
  const sellerId = positiveInt(req.body.seller_id, 'seller_id');
  const productId = req.body.product_id != null ? positiveInt(req.body.product_id, 'product_id') : null;
  const sessionKey = typeof req.body.session_key === 'string' ? req.body.session_key.trim().slice(0, 80) : null;
  const visitorUserId = optionalUserId(req);

  const [[seller]] = await pool.query(
    "SELECT sp.user_id FROM seller_profiles sp JOIN users u ON u.id=sp.user_id AND u.role='seller' AND u.is_active=1 WHERE sp.user_id = ? AND sp.status = 'approved'",
    [sellerId],
  );
  if (!seller) throw new AppError(404, 'Không tìm thấy gian hàng.');

  if (sessionKey) {
    const [[recent]] = await pool.query(
      `SELECT id FROM store_visits
       WHERE seller_id = ? AND session_key = ? AND (product_id <=> ?)
         AND created_at >= DATE_SUB(NOW(), INTERVAL 15 MINUTE)
       LIMIT 1`,
      [sellerId, sessionKey, productId],
    );
    if (recent) return res.json({ ok: true, deduplicated: true });
  }

  await pool.query(
    'INSERT INTO store_visits (seller_id, product_id, visitor_user_id, session_key) VALUES (?, ?, ?, ?)',
    [sellerId, productId, visitorUserId, sessionKey],
  );
  res.status(201).json({ ok: true });
}));

router.get('/stores/:id', asyncHandler(async (req, res) => {
  const id = positiveInt(req.params.id, 'seller_id');
  const [[store]] = await pool.query(
    `SELECT sp.user_id AS id, sp.farm_name AS name, sp.farm_address, sp.description,
            sp.logo_url, sp.cover_image_url, sp.created_at,
            fsc.status = 'verified' AS food_safety_verified,
            (SELECT COUNT(*) FROM buyer_followed_shops fs WHERE fs.seller_id = sp.user_id) AS follower_count
     FROM seller_profiles sp JOIN users u ON u.id=sp.user_id AND u.role='seller' AND u.is_active=1
     LEFT JOIN seller_food_safety_certificates fsc ON fsc.seller_id = sp.user_id
     WHERE sp.user_id = ? AND sp.status = 'approved'`,
    [id],
  );
  if (!store) throw new AppError(404, 'Không tìm thấy gian hàng.');
  res.json(store);
}));

router.get('/stores/:id/promotions', asyncHandler(async (req, res) => {
  const sellerId = positiveInt(req.params.id, 'seller_id');
  const [[seller]] = await pool.query(
    "SELECT sp.user_id FROM seller_profiles sp JOIN users u ON u.id=sp.user_id AND u.role='seller' AND u.is_active=1 WHERE sp.user_id = ? AND sp.status = 'approved'", [sellerId],
  );
  if (!seller) throw new AppError(404, 'Không tìm thấy gian hàng.');
  const [promotions] = await pool.query(
    `SELECT code, discount_percent, DATE_FORMAT(ends_at, '%Y-%m-%d') AS ends_on
     FROM promotions
     WHERE seller_id = ? AND active = 1 AND discount_target = 'items'
       AND EXISTS (SELECT 1 FROM users u WHERE u.id = promotions.seller_id AND u.role='seller' AND u.is_active=1)
       AND (starts_at IS NULL OR starts_at <= CURRENT_TIMESTAMP)
       AND (ends_at IS NULL OR ends_at >= CURRENT_TIMESTAMP)
       AND (max_uses IS NULL OR use_count < max_uses)
     ORDER BY discount_percent DESC, ends_at ASC, code`,
    [sellerId],
  );
  res.json(promotions);
}));

router.get('/stats', asyncHandler(async (_req, res) => {
  const [[buyers]] = await pool.query("SELECT COUNT(*) AS total FROM users WHERE role IN ('customer','seller')");
  const [[sellers]] = await pool.query("SELECT COUNT(*) AS total FROM seller_profiles sp JOIN users u ON u.id=sp.user_id AND u.role='seller' AND u.is_active=1 WHERE sp.status = 'approved'");
  const [[products]] = await pool.query(`SELECT COUNT(*) AS total FROM products p WHERE p.is_active = 1 AND ${publicFoodSafetyEligibility('p')} AND (p.seller_id IS NULL OR EXISTS (SELECT 1 FROM seller_profiles sp JOIN users shop_user ON shop_user.id = sp.user_id AND shop_user.role = 'seller' WHERE sp.user_id = p.seller_id AND sp.status = 'approved'))`);
  const [[reviews]] = await pool.query('SELECT COUNT(*) AS total FROM reviews');
  res.json({ buyers: Number(buyers.total), sellers: Number(sellers.total), products: Number(products.total), reviews: Number(reviews.total) });
}));

router.get('/reviews', asyncHandler(async (_req, res) => {
  const [rows] = await pool.query(
    `SELECT r.id, r.rating, r.comment, r.created_at, u.name AS customer_name, p.name AS product_name
     FROM reviews r JOIN users u ON u.id = r.user_id JOIN products p ON p.id = r.product_id
     WHERE p.is_active = 1 AND ${publicFoodSafetyEligibility('p')} AND (p.seller_id IS NULL OR EXISTS (SELECT 1 FROM seller_profiles sp JOIN users shop_user ON shop_user.id = sp.user_id AND shop_user.role = 'seller' WHERE sp.user_id = p.seller_id AND sp.status = 'approved'))
       AND TRIM(COALESCE(r.comment, '')) <> ''
     ORDER BY r.created_at DESC LIMIT 6`);
  res.json(rows);
}));

module.exports = router;
