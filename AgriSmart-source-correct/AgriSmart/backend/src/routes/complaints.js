const router = require('express').Router();
const pool = require('../db');
const { auth, allowRoles, BUYER_ROLES } = require('../middleware');
const AppError = require('../lib/AppError');
const asyncHandler = require('../lib/asyncHandler');
const { positiveInt } = require('../lib/validate');

router.use(auth());
const STAFF = ['staff', 'manager', 'admin'];

router.post('/', allowRoles(...BUYER_ROLES), asyncHandler(async (req, res) => {
  const orderId = positiveInt(req.body.order_id, 'order_id');
  const productId = req.body.product_id ? positiveInt(req.body.product_id, 'product_id') : null;
  const issueType = String(req.body.issue_type || '').trim().slice(0, 80);
  const description = String(req.body.description || '').trim();
  if (!issueType || description.length < 10) throw new AppError(400, 'Vui lòng chọn loại vấn đề và mô tả ít nhất 10 ký tự');
  const [[order]] = await pool.query('SELECT id, status FROM orders WHERE id = ? AND user_id = ?', [orderId, req.user.id]);
  if (!order || order.status === 'cancelled') throw new AppError(404, 'Không tìm thấy đơn hợp lệ');
  if (issueType === 'Yêu cầu đổi trả / hoàn tiền') {
    if (!BUYER_ROLES.includes(req.user.role) || order.status !== 'completed' || !productId) {
      throw new AppError(400, 'Chỉ gửi yêu cầu đổi trả cho mặt hàng trong đơn đã hoàn thành.');
    }
  }
  if (productId) {
    const [[item]] = await pool.query('SELECT id FROM order_items WHERE order_id = ? AND product_id = ?', [orderId, productId]);
    if (!item) throw new AppError(400, 'Sản phẩm không thuộc đơn hàng này');
  }
  const evidenceUrl = req.body.evidence_url ? String(req.body.evidence_url).trim().slice(0, 2000) : null;
  if (evidenceUrl && !/^https?:\/\//i.test(evidenceUrl)) throw new AppError(400, 'Đường dẫn bằng chứng phải bắt đầu bằng http:// hoặc https://');
  const [result] = await pool.query(
    'INSERT INTO complaints(user_id,order_id,product_id,issue_type,description,evidence_url) VALUES(?,?,?,?,?,?)',
    [req.user.id, orderId, productId, issueType, description, evidenceUrl]);
  res.status(201).json({ id: result.insertId, status: 'submitted' });
}));

router.get('/', asyncHandler(async (req, res) => {
  let clause = 'c.user_id = ?';
  let params = [req.user.id];
  if (STAFF.includes(req.user.role)) { clause = '1 = 1'; params = []; }
  else if (req.user.role === 'seller' && req.query.view !== 'buyer') {
    clause = 'EXISTS (SELECT 1 FROM order_items oi JOIN products p ON p.id = oi.product_id WHERE oi.order_id = c.order_id AND p.seller_id = ? AND (c.product_id IS NULL OR oi.product_id = c.product_id))';
    params = [req.user.id];
  }
  const [rows] = await pool.query(
    `SELECT c.*, u.name customer_name, p.name product_name,
            r.amount AS refund_amount, r.recorded_at AS refund_recorded_at, r.transfer_reference AS refund_reference,
            r.points_restored AS refund_points_restored, r.points_reversed AS refund_points_reversed, j.status AS automatic_refund_status
     FROM complaints c LEFT JOIN order_item_refunds r ON r.complaint_id = c.id
     LEFT JOIN sepay_refund_jobs j ON j.complaint_id = c.id
     JOIN users u ON u.id = c.user_id LEFT JOIN products p ON p.id = c.product_id
     WHERE ${clause} ORDER BY c.created_at DESC`, params);
  if (!rows.length) return res.json(rows);
  if (req.user.role === 'seller' && req.query.view !== 'buyer') {
    return res.json(rows.map(({ refund_reference, ...row }) => row));
  }
  const [responses] = await pool.query(
    `SELECT r.complaint_id, r.response, u.name AS seller_name
     FROM seller_complaint_responses r JOIN users u ON u.id = r.seller_id WHERE r.complaint_id IN (?)`,
    [rows.map(row => row.id)],
  );
  res.json(rows.map(row => ({ ...row, seller_responses: responses.filter(response => response.complaint_id === row.id) })));
}));

router.patch('/:id/return-shipment', allowRoles(...BUYER_ROLES), asyncHandler(async (req, res) => {
  const id = positiveInt(req.params.id, 'id');
  const carrier = typeof req.body.carrier === 'string' ? req.body.carrier.trim() : '';
  const tracking = typeof req.body.tracking === 'string' ? req.body.tracking.trim() : '';
  if (!carrier || carrier.length > 80 || !tracking || tracking.length > 100) {
    throw new AppError(400, 'Hãy nhập hãng vận chuyển và mã vận đơn hợp lệ.');
  }
  const [result] = await pool.query(
    `UPDATE complaints SET return_status = 'sent', return_carrier = ?, return_tracking = ?, return_updated_at = NOW()
     WHERE id = ? AND user_id = ? AND product_id IS NOT NULL AND issue_type = ?
       AND status IN ('submitted','investigating') AND return_status = 'approved'`,
    [carrier, tracking, id, req.user.id, 'Yêu cầu đổi trả / hoàn tiền'],
  );
  if (!result.affectedRows) throw new AppError(409, 'Yêu cầu chưa được duyệt gửi trả hoặc đã đổi trạng thái.');
  res.json({ return_status: 'sent' });
}));

router.patch('/:id/status', allowRoles(...STAFF), asyncHandler(async (req, res) => {
  const id = positiveInt(req.params.id, 'id');
  const allowed = ['submitted', 'investigating', 'resolved', 'rejected', 'undetermined'];
  if (!allowed.includes(req.body.status)) throw new AppError(400, 'Trạng thái khiếu nại không hợp lệ');
  const [result] = await pool.query(`UPDATE complaints c SET status = ?, staff_note = ? WHERE id = ?
      AND NOT EXISTS (SELECT 1 FROM sepay_refund_jobs j WHERE j.complaint_id = c.id AND j.status IN ('queued','pending'))
      AND NOT EXISTS (SELECT 1 FROM order_item_refunds r WHERE r.complaint_id = c.id)`,
    [req.body.status, String(req.body.staff_note || '').slice(0, 5000) || null, id]);
  if (!result.affectedRows) throw new AppError(409, 'Không cập nhật được yêu cầu. Hồ sơ có thể đã hoàn tiền hoặc đang chờ SePay xử lý.');
  res.json({ id, status: req.body.status });
}));

module.exports = router;
