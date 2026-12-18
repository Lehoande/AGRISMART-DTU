const router = require('express').Router();
const pool = require('../db');
const { auth, allowRoles, BUYER_ROLES } = require('../middleware');
const AppError = require('../lib/AppError');
const asyncHandler = require('../lib/asyncHandler');
const { positiveInt } = require('../lib/validate');
const { publicFoodSafetyEligibility } = require('../lib/productFoodSafety');

router.use(auth(), allowRoles(...BUYER_ROLES));

router.get('/', asyncHandler(async (req, res) => {
  const [products, shops] = await Promise.all([
    pool.query('SELECT product_id FROM buyer_saved_products WHERE buyer_id = ? ORDER BY saved_at DESC, product_id DESC', [req.user.id]),
    pool.query(
      `SELECT f.seller_id AS id, COALESCE(NULLIF(p.farm_name, ''), u.name) AS name
       FROM buyer_followed_shops f JOIN users u ON u.id = f.seller_id AND u.is_active = 1 AND u.role = 'seller'
       LEFT JOIN seller_profiles p ON p.user_id = f.seller_id
       WHERE f.buyer_id = ? ORDER BY f.saved_at DESC, f.seller_id DESC`, [req.user.id],
    ),
  ]);
  res.json({ products: products[0].map(row => Number(row.product_id)),
    shops: shops[0].map(row => ({ id: Number(row.id), name: row.name })) });
}));

const resources = Object.freeze({
  products: { table: 'buyer_saved_products', column: 'product_id',
    target: `SELECT id FROM products p WHERE id = ? AND p.is_active = 1 AND ${publicFoodSafetyEligibility('p')}` },
  shops: { table: 'buyer_followed_shops', column: 'seller_id',
    target: "SELECT sp.user_id FROM seller_profiles sp JOIN users u ON u.id=sp.user_id AND u.role='seller' AND u.is_active=1 WHERE sp.user_id = ? AND sp.status = 'approved'" },
});

function resource(kind) {
  if (!Object.hasOwn(resources, kind)) throw new AppError(404, 'Không tìm thấy mục đã lưu.');
  return resources[kind];
}

router.put('/:kind/:id', asyncHandler(async (req, res) => {
  const { table, column, target } = resource(req.params.kind);
  const id = positiveInt(req.params.id, 'id');
  const [[entry]] = await pool.query(target, [id]);
  if (!entry && req.query.import === '1') return res.json({ ok: true });
  if (!entry) throw new AppError(404, 'Mục này hiện không có trên AgriSmart.');
  await pool.query(
    `INSERT INTO ${table} (buyer_id, ${column}) VALUES (?, ?) ON DUPLICATE KEY UPDATE saved_at = saved_at`,
    [req.user.id, id],
  );
  res.json({ ok: true });
}));

router.delete('/:kind/:id', asyncHandler(async (req, res) => {
  const { table, column } = resource(req.params.kind);
  const id = positiveInt(req.params.id, 'id');
  await pool.query(`DELETE FROM ${table} WHERE buyer_id = ? AND ${column} = ?`, [req.user.id, id]);
  res.json({ ok: true });
}));

module.exports = router;
