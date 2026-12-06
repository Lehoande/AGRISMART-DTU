const router = require('express').Router();
const pool = require('../db');
const { auth, allowRoles, BUYER_ROLES } = require('../middleware');
const asyncHandler = require('../lib/asyncHandler');
const { earnPerVnd, pointValue, maxRedeemPercent, getBalance } = require('../services/loyaltyPoints');

router.get('/', auth(), allowRoles(...BUYER_ROLES), asyncHandler(async (req, res) => {
  const [balance, [history]] = await Promise.all([
    getBalance(pool, req.user.id),
    pool.query(
      `SELECT * FROM (
         SELECT CONCAT('points-', id) AS id, order_id, entry_type, points, created_at
         FROM buyer_points_ledger WHERE buyer_id = ?
         UNION ALL
         SELECT CONCAT('refund-', id), order_id, 'refund', points_restored - points_reversed, recorded_at
         FROM order_item_refunds WHERE buyer_id = ? AND points_restored <> points_reversed
       ) ledger ORDER BY created_at DESC, id DESC LIMIT 50`, [req.user.id, req.user.id],
    ),
  ]);
  res.json({ balance, history, policy: { earnPerVnd, pointValue, maxRedeemPercent } });
}));

module.exports = router;
