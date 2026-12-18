const router = require('express').Router();
const pool = require('../db');
const { auth, allowRoles, BUYER_ROLES } = require('../middleware');
const AppError = require('../lib/AppError');
const asyncHandler = require('../lib/asyncHandler');
const { positiveInt } = require('../lib/validate');
const { publicFoodSafetyEligibility } = require('../lib/productFoodSafety');

const targets = Object.freeze({
  products: { table: 'buyer_product_views', column: 'product_id',
    source: `SELECT id FROM products p WHERE p.id = ? AND p.is_active = 1 AND ${publicFoodSafetyEligibility('p')}` },
  shops: { table: 'buyer_shop_views', column: 'seller_id',
    source: "SELECT sp.user_id FROM seller_profiles sp JOIN users u ON u.id=sp.user_id AND u.role='seller' AND u.is_active=1 WHERE sp.user_id = ? AND sp.status = 'approved'" },
});

router.post('/:kind/:id', auth(), allowRoles(...BUYER_ROLES), asyncHandler(async (req, res) => {
  if (!Object.hasOwn(targets, req.params.kind)) throw new AppError(404, 'Không tìm thấy mục.');
  const { table, column, source } = targets[req.params.kind];
  const id = positiveInt(req.params.id, 'id');
  await pool.query(
    `INSERT INTO ${table} (buyer_id, ${column}, viewed_on)
     SELECT ?, ?, CURDATE() FROM DUAL WHERE EXISTS (${source})
     ON DUPLICATE KEY UPDATE viewed_on = CURDATE()`, [req.user.id, id, id],
  );
  res.json({ ok: true });
}));

module.exports = router;
