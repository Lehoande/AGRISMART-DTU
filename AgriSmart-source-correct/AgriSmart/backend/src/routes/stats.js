const router = require('express').Router();
const pool = require('../db');
const { auth, allowRoles, BUYER_ROLES } = require('../middleware');
const AppError = require('../lib/AppError');
const asyncHandler = require('../lib/asyncHandler');

function parseRange(q) {
  const parseDay = (value, endOfDay = false) => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
    const date = new Date(`${value}T${endOfDay ? '23:59:59.999' : '00:00:00.000'}Z`);
    return Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== value ? null : date;
  };
  const rawFrom = q.from == null || q.from === '' ? null : String(q.from);
  const rawTo = q.to == null || q.to === '' ? null : String(q.to);
  const to = rawTo ? parseDay(rawTo, true) : new Date();
  const from = rawFrom ? parseDay(rawFrom) : new Date(to.getTime() - 29 * 86400000);
  if (!to || !from || from > to) {
    throw new AppError(400, 'from/to phải theo định dạng YYYY-MM-DD và from không sau to.');
  }
  return { from, to };
}

// Buyer data is always scoped to the authenticated account.
router.get('/buyer/summary', auth(), allowRoles(...BUYER_ROLES), asyncHandler(async (req, res) => {
  const userId = req.user.id;
  const [[totals]] = await pool.query(
    `SELECT COUNT(*) AS orders,
       SUM(status = 'completed') AS completed_orders,
       SUM(status = 'shipping') AS shipping_orders,
       SUM(status = 'cancelled') AS cancelled_orders,
       COALESCE(SUM(CASE WHEN status = 'completed' AND payment_status = 'paid'
         THEN total - COALESCE((SELECT SUM(f.amount) FROM order_item_refunds f WHERE f.order_id=orders.id),0) ELSE 0 END), 0) AS total_spent
     FROM orders WHERE user_id = ?`, [userId],
  );
  const [monthly] = await pool.query(
    `SELECT DATE_FORMAT(created_at, '%Y-%m') AS label, COUNT(*) AS orders,
       COALESCE(SUM(CASE WHEN status = 'completed' AND payment_status = 'paid'
         THEN total - COALESCE((SELECT SUM(f.amount) FROM order_item_refunds f WHERE f.order_id=orders.id),0) ELSE 0 END), 0) AS spent
     FROM orders WHERE user_id = ? AND created_at >= DATE_SUB(CURDATE(), INTERVAL 11 MONTH)
     GROUP BY label ORDER BY label`, [userId],
  );
  const [categories] = await pool.query(
    `SELECT COALESCE(c.name, 'Khác') AS category_name, SUM(oi.quantity) AS units
     FROM orders o JOIN order_items oi ON oi.order_id = o.id
     LEFT JOIN products p ON p.id = oi.product_id LEFT JOIN categories c ON c.id = p.category_id
     WHERE o.user_id = ? AND o.status = 'completed' AND o.payment_status = 'paid'
       AND NOT EXISTS (SELECT 1 FROM order_item_refunds f WHERE f.order_id=o.id AND f.product_id=oi.product_id)
     GROUP BY category_name ORDER BY units DESC LIMIT 5`, [userId],
  );
  const [[engagement]] = await pool.query(
    `SELECT (SELECT COUNT(*) FROM reviews WHERE user_id = ?) AS reviews,
            (SELECT COUNT(*) FROM complaints WHERE user_id = ?) AS complaints`, [userId, userId],
  );
  res.json({
    orders: Number(totals.orders || 0), completed_orders: Number(totals.completed_orders || 0),
    shipping_orders: Number(totals.shipping_orders || 0), cancelled_orders: Number(totals.cancelled_orders || 0),
    total_spent: Number(totals.total_spent || 0), reviews: Number(engagement.reviews || 0),
    complaints: Number(engagement.complaints || 0),
    monthly: monthly.map(row => ({ label: row.label, orders: Number(row.orders), spent: Number(row.spent) })),
    top_categories: categories.map(row => ({ category_name: row.category_name, units: Number(row.units) })),
  });
}));

router.use(auth(), allowRoles('manager', 'admin'));

// Realized revenue only includes completed, paid, non-refunded orders.
router.get('/revenue', asyncHandler(async (req, res) => {
  const fmt = { daily: '%Y-%m-%d', monthly: '%Y-%m' }[req.query.period || 'daily'];
  if (!fmt) throw new AppError(400, 'period phải là daily hoặc monthly');
  const { from, to } = parseRange(req.query);
  const [rows] = await pool.query(
    `SELECT DATE_FORMAT(o.created_at, '${fmt}') AS period, COUNT(*) AS orders,
            SUM(o.total - o.shipping_fee - COALESCE((SELECT SUM(f.amount) FROM order_item_refunds f WHERE f.order_id=o.id),0)) AS revenue,
            SUM(o.shipping_fee) AS shipping_collected
     FROM orders o WHERE o.status = 'completed' AND o.payment_status = 'paid'
       AND o.created_at BETWEEN ? AND ? GROUP BY period ORDER BY period`, [from, to]);
  res.json(rows.map(row => ({ ...row, orders: Number(row.orders), revenue: Number(row.revenue || 0), shipping_collected: Number(row.shipping_collected || 0) })));
}));

router.get('/top-products', asyncHandler(async (req, res) => {
  const requested = Number(req.query.limit) || 5;
  const limit = Number.isInteger(requested) ? Math.max(1, Math.min(requested, 50)) : 5;
  const { from, to } = parseRange(req.query);
  const [rows] = await pool.query(
    `SELECT oi.product_id, oi.product_name, SUM(oi.quantity) AS total_sold,
            SUM(oi.unit_price * oi.quantity) AS revenue
     FROM order_items oi JOIN orders o ON o.id = oi.order_id
     WHERE o.status = 'completed' AND o.payment_status = 'paid' AND o.created_at BETWEEN ? AND ?
       AND NOT EXISTS (SELECT 1 FROM order_item_refunds f WHERE f.order_id=o.id AND f.product_id=oi.product_id)
     GROUP BY oi.product_id, oi.product_name ORDER BY total_sold DESC LIMIT ?`, [from, to, limit]);
  res.json(rows.map(row => ({ ...row, total_sold: Number(row.total_sold), revenue: Number(row.revenue || 0) })));
}));

router.get('/summary', asyncHandler(async (_req, res) => {
  const [[rev]] = await pool.query(`SELECT COALESCE(SUM(o.total - o.shipping_fee - COALESCE((SELECT SUM(f.amount) FROM order_item_refunds f WHERE f.order_id=o.id),0)),0) AS total_revenue,
      COALESCE(SUM(shipping_fee),0) AS shipping_collected, COUNT(*) AS completed_paid_orders
    FROM orders o WHERE o.status = 'completed' AND o.payment_status = 'paid'`);
  const [by_status] = await pool.query('SELECT status, COUNT(*) AS count FROM orders GROUP BY status');
  const [[low]] = await pool.query('SELECT COUNT(*) AS low_stock_products FROM products WHERE is_active = 1 AND stock <= low_stock_threshold');
  const [[cust]] = await pool.query("SELECT COUNT(*) AS customers FROM users WHERE role = 'customer' AND is_active = 1");
  res.json({ ...rev, total_revenue: Number(rev.total_revenue), shipping_collected: Number(rev.shipping_collected), completed_paid_orders: Number(rev.completed_paid_orders), orders_by_status: by_status, ...low, ...cust });
}));

module.exports = router;
