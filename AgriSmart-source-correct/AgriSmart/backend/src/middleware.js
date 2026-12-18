const jwt = require('jsonwebtoken');
const pool = require('./db');
const asyncHandler = require('./lib/asyncHandler');

const BUYER_ROLES = ['customer', 'seller'];

function auth(required = true) {
  return asyncHandler(async (req, res, next) => {
    const header = req.headers.authorization || '';
    const token = header.startsWith('Bearer ') ? header.slice(7) : null;
    if (!token) return required ? res.status(401).json({ message: 'Please log in.' }) : next();
    let claims;
    try {
      claims = jwt.verify(token, process.env.JWT_SECRET);
    } catch {
      return res.status(401).json({ message: 'Invalid or expired token.' });
    }
    if (!Number.isSafeInteger(Number(claims?.id)) || Number(claims.id) < 1) {
      return res.status(401).json({ message: 'Invalid or expired token.' });
    }
    const [[user]] = await pool.query('SELECT id, role, role_revision, is_active FROM users WHERE id = ?', [claims.id]);
    if (!user || Number(user.is_active) !== 1) return res.status(401).json({ message: 'Tài khoản đã bị khóa hoặc không còn hoạt động.' });
    if (user.role !== claims.role || Number(user.role_revision) !== Number(claims.role_revision ?? 0)) return res.status(401).json({ message: 'Invalid or expired token.' });
    req.user = { ...claims, id: user.id, role: user.role };
    next();
  });
}

function allowRoles(...roles) {
  return (req, res, next) => req.user && roles.includes(req.user.role)
    ? next() : res.status(403).json({ message: 'Access denied.' });
}

const requireApprovedSeller = asyncHandler(async (req, res, next) => {
  if (req.user.role !== 'seller') return next();
  const [[shop]] = await pool.query("SELECT user_id FROM seller_profiles WHERE user_id = ? AND status = 'approved'", [req.user.id]);
  if (!shop) return res.status(403).json({ message: 'Gian hàng cần được duyệt để thực hiện thao tác này.' });
  next();
});

module.exports = { auth, allowRoles, BUYER_ROLES, requireApprovedSeller };
