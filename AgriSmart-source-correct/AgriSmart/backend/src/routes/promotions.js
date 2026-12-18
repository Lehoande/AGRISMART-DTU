const router = require('express').Router();
const pool = require('../db');
const AppError = require('../lib/AppError');
const asyncHandler = require('../lib/asyncHandler');

router.get('/', asyncHandler(async (req, res) => {
  const [rows] = await pool.query(
    `SELECT m.code, m.discount_percent, m.seller_id, m.discount_target, sp.farm_name AS seller_name, m.ends_at
     FROM promotions m LEFT JOIN seller_profiles sp ON sp.user_id = m.seller_id AND sp.status = 'approved' AND EXISTS (SELECT 1 FROM users u WHERE u.id=sp.user_id AND u.role='seller' AND u.is_active=1)
     WHERE (sp.user_id IS NOT NULL OR (m.seller_id IS NULL AND m.discount_target = 'shipping'))
       AND m.active = 1 AND (m.starts_at IS NULL OR m.starts_at <= NOW())
       AND (m.ends_at IS NULL OR m.ends_at >= NOW())
       AND (m.max_uses IS NULL OR m.use_count < m.max_uses)
     ORDER BY m.ends_at IS NULL, m.ends_at, m.code LIMIT 100`,
  );
  res.json(rows);
}));

router.get('/:code', asyncHandler(async (req, res) => {
  const code = String(req.params.code || '').trim().toUpperCase();
  const [[promotion]] = await pool.query(
    `SELECT code, discount_percent, seller_id, discount_target FROM promotions WHERE code = ? AND active = 1
     AND (starts_at IS NULL OR starts_at <= NOW()) AND (ends_at IS NULL OR ends_at >= NOW())
     AND (max_uses IS NULL OR use_count < max_uses)
     AND (seller_id IS NULL OR EXISTS (
       SELECT 1 FROM seller_profiles sp JOIN users shop_user ON shop_user.id = sp.user_id AND shop_user.role = 'seller' AND shop_user.is_active=1 WHERE sp.user_id = promotions.seller_id AND sp.status = 'approved'
     ))`, [code]);
  if (!promotion) throw new AppError(404, 'Mã giảm giá không hợp lệ hoặc đã hết hạn');
  res.json(promotion);
}));

module.exports = router;
