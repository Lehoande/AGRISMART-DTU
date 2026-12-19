const router = require('express').Router();
const pool = require('../db');
const { auth, allowRoles } = require('../middleware');
const AppError = require('../lib/AppError');
const asyncHandler = require('../lib/asyncHandler');
const { notifyUser } = require('../services/notificationService');
const { positiveInt } = require('../lib/validate');
const orderService = require('../services/orderService');
const { STATUSES } = require('../services/orderStatus');
const { publicFoodSafetyEligibility } = require('../lib/productFoodSafety');
const { decryptSensitive, decryptBuffer } = require('../lib/sensitiveDocuments');
const { lockUniqueSellerPhone } = require('../lib/sellerPhone');

router.use(auth(), allowRoles('admin', 'manager'));

async function recordAdminAudit(executor, actorId, action, targetType, targetId, summary) {
  try {
    await executor.query(
      'INSERT INTO admin_audit_log (actor_id, action, target_type, target_id, summary) VALUES (?, ?, ?, ?, ?)',
      [actorId || null, action, targetType, targetId == null ? null : String(targetId), String(summary).slice(0, 500)],
    );
  } catch (error) {
    // An audit write must not turn a completed admin action into a misleading API failure.
    console.error('[admin-audit] Unable to record action:', error.message);
  }
}

router.get('/audit-log', allowRoles('admin'), asyncHandler(async (req, res) => {
  const requestedLimit = Number(req.query.limit || 50);
  const limit = Number.isInteger(requestedLimit) ? Math.max(1, Math.min(requestedLimit, 100)) : 50;
  const [rows] = await pool.query(
    `SELECT l.id, l.action, l.target_type, l.target_id, l.summary, l.created_at,
            u.id actor_id, u.public_id actor_public_id, u.name actor_name, u.email actor_email
     FROM admin_audit_log l LEFT JOIN users u ON u.id = l.actor_id
     ORDER BY l.id DESC LIMIT ?`, [limit],
  );
  res.json(rows);
}));

router.get('/stats', asyncHandler(async (_req, res) => {
  const [[totals]] = await pool.query(`SELECT
    (SELECT COUNT(*) FROM users WHERE role = 'customer' AND is_active = 1) AS customers,
    (SELECT COUNT(*) FROM users WHERE role = 'seller' AND is_active = 1) AS sellers,
    (SELECT COUNT(*) FROM seller_profiles sp JOIN users u ON u.id=sp.user_id AND u.is_active=1 WHERE sp.status='pending') AS pending_sellers,
    (SELECT COUNT(*) FROM seller_profiles sp JOIN users u ON u.id=sp.user_id AND u.is_active=1 WHERE sp.status='approved') AS verified_sellers,
    (SELECT COUNT(*) FROM seller_profiles sp JOIN users u ON u.id=sp.user_id AND u.is_active=1) AS stores,
    (SELECT COUNT(*) FROM products p WHERE p.is_active=1 AND ${publicFoodSafetyEligibility('p')}) AS products,
    (SELECT COALESCE(SUM(stock),0) FROM products WHERE is_active=1) AS inventory_units,
    (SELECT COUNT(*) FROM orders) AS orders,
    (SELECT COUNT(*) FROM orders WHERE status IN ('pending','confirmed','shipping')) AS processing_orders,
    (SELECT COUNT(*) FROM orders WHERE status='completed') AS completed_orders,
    (SELECT COUNT(*) FROM orders WHERE status='cancelled') AS cancelled_orders,
    (SELECT COALESCE(SUM(o.total - o.shipping_fee - COALESCE((SELECT SUM(f.amount) FROM order_item_refunds f WHERE f.order_id=o.id),0)),0)
      FROM orders o WHERE o.status='completed' AND o.payment_status='paid') AS revenue,
    (SELECT COALESCE(SUM(shipping_fee),0) FROM orders WHERE status='completed' AND payment_status='paid') AS shipping_collected,
    (SELECT COUNT(*) FROM complaints) AS complaints,
    (SELECT COUNT(*) FROM complaints WHERE status NOT IN ('resolved','rejected')) AS open_complaints`);
  const [ordersByStatus] = await pool.query('SELECT status, COUNT(*) AS count FROM orders GROUP BY status');
  const [monthlyRevenue] = await pool.query(
    `SELECT DATE_FORMAT(o.created_at, '%Y-%m') AS label, COUNT(*) AS orders,
            COALESCE(SUM(o.total - o.shipping_fee - COALESCE((SELECT SUM(f.amount) FROM order_item_refunds f WHERE f.order_id=o.id),0)),0) AS revenue
     FROM orders o
     WHERE o.status='completed' AND o.payment_status='paid'
       AND o.created_at >= DATE_SUB(DATE_FORMAT(CURDATE(), '%Y-%m-01'), INTERVAL 11 MONTH)
     GROUP BY label ORDER BY label`);
  const byMonth = new Map(monthlyRevenue.map(row => [row.label, row]));
  const revenueByMonth = [];
  const now = new Date();
  if (monthlyRevenue.length) for (let offset = 11; offset >= 0; offset -= 1) {
    const month = new Date(now.getFullYear(), now.getMonth() - offset, 1);
    const label = `${month.getFullYear()}-${String(month.getMonth() + 1).padStart(2, '0')}`;
    const row = byMonth.get(label);
    revenueByMonth.push({ label, orders: Number(row?.orders || 0), revenue: Number(row?.revenue || 0) });
  }
  const [topProducts] = await pool.query(
    `SELECT oi.product_name, SUM(oi.quantity) sold
     FROM order_items oi JOIN orders o ON o.id=oi.order_id
     WHERE o.status='completed' AND o.payment_status='paid'
       AND NOT EXISTS (SELECT 1 FROM order_item_refunds f WHERE f.order_id=o.id AND f.product_id=oi.product_id)
     GROUP BY oi.product_id, oi.product_name ORDER BY sold DESC LIMIT 5`);
  const [sellerRevenue] = await pool.query(
    `SELECT u.id seller_id, sp.farm_name seller_name,
            COALESCE(SUM(CASE WHEN o.id IS NOT NULL THEN GREATEST(oi.unit_price * oi.quantity - COALESCE(f.amount,0),0) ELSE 0 END),0) revenue
     FROM seller_profiles sp JOIN users u ON u.id=sp.user_id
    LEFT JOIN products p ON p.seller_id=sp.user_id LEFT JOIN order_items oi ON oi.product_id=p.id
     LEFT JOIN orders o ON o.id=oi.order_id AND o.status='completed' AND o.payment_status='paid'
     LEFT JOIN order_item_refunds f ON f.order_id=o.id AND f.product_id=oi.product_id
     WHERE u.is_active=1 GROUP BY u.id, sp.farm_name ORDER BY revenue DESC LIMIT 10`);
  res.json({
    ...totals,
    revenue: Number(totals.revenue || 0), shipping_collected: Number(totals.shipping_collected || 0),
    orders_by_status: ordersByStatus.map(row => ({ status: row.status, count: Number(row.count) })),
    revenue_by_month: revenueByMonth,
    topProducts: topProducts.map(row => ({ product_name: row.product_name, sold: Number(row.sold) })),
    seller_revenue: sellerRevenue.map(row => ({ seller_id: Number(row.seller_id), seller_name: row.seller_name, revenue: Number(row.revenue) })),
  });
}));

router.patch('/orders/:id/status-override', allowRoles('admin'), asyncHandler(async (req, res) => {
  const orderId = positiveInt(req.params.id, 'id');
  const status = String(req.body.status || '');
  const reason = typeof req.body.reason === 'string' ? req.body.reason.trim() : '';
  if (!STATUSES.includes(status)) throw new AppError(400, 'Trạng thái đơn hàng không hợp lệ.');
  if (reason.length < 5 || reason.length > 500) throw new AppError(400, 'Lý do can thiệp phải từ 5 đến 500 ký tự.');
  const [[order]] = await pool.query('SELECT status FROM orders WHERE id = ?', [orderId]);
  if (!order) throw new AppError(404, 'Không tìm thấy đơn hàng.');
  const result = await orderService.updateStatus(orderId, status, req.user, reason);
  await recordAdminAudit(pool, req.user.id, 'order_status_override', 'order', orderId,
    `Can thiệp trạng thái đơn #${orderId}: ${order.status} → ${status}. Lý do: ${reason}`);
  res.json(result);
}));

router.get('/operations-queue', asyncHandler(async (req, res) => {
  const [[queue]] = await pool.query(`SELECT
    (SELECT COUNT(*) FROM seller_profiles WHERE status = 'pending') AS seller_apps,
    (SELECT COUNT(*) FROM seller_food_safety_certificates WHERE status = 'pending') AS food_safety_certs,
    (SELECT COUNT(*) FROM product_food_safety_certificates WHERE status = 'pending') AS product_food_safety_certs,
    (SELECT COUNT(*) FROM product_batches WHERE status = 'pending' AND is_legacy = FALSE) AS product_batches_pending,
    (SELECT COUNT(*) FROM orders WHERE status = 'pending') AS pending_orders,
    (SELECT COUNT(*) FROM orders WHERE status = 'pending' AND payment_method = 'banking'
      AND payment_status = 'unpaid' AND bank_transfer_claimed_at IS NOT NULL) AS bank_claims,
    (SELECT COUNT(*) FROM complaints WHERE status IN ('submitted','investigating','undetermined')) AS complaints,
    (SELECT COUNT(*) FROM product_content_reports WHERE status = 'pending') AS product_reports,
    (SELECT COUNT(*) FROM products WHERE is_active = 1 AND stock <= low_stock_threshold) AS low_stock`);
  if (req.user.role === 'admin') {
    const [[finance]] = await pool.query(`SELECT
      (SELECT COUNT(*) FROM sepay_refund_jobs WHERE status IN ('queued','pending')) AS sepay_pending,
      (SELECT COUNT(*) FROM seller_payouts WHERE status = 'prepared') AS prepared_payouts`);
    Object.assign(queue, finance);
  }
  res.json(queue);
}));

router.get('/shipping-vouchers', allowRoles('admin'), asyncHandler(async (_req, res) => {
  const [rows] = await pool.query(
    "SELECT code, discount_percent, ends_at, max_uses, use_count, active FROM promotions WHERE seller_id IS NULL AND discount_target = 'shipping' ORDER BY ends_at DESC, code",
  );
  res.json(rows);
}));

router.post('/shipping-vouchers', allowRoles('admin'), asyncHandler(async (req, res) => {
  const code = typeof req.body.code === 'string' ? req.body.code.trim().toUpperCase() : '';
  const percent = positiveInt(req.body.discount_percent, 'Mức giảm');
  const days = positiveInt(req.body.days, 'Số ngày hiệu lực');
  const maxUses = positiveInt(req.body.max_uses, 'Giới hạn lượt dùng');
  if (!/^[A-Z0-9][A-Z0-9_-]{2,39}$/.test(code) || percent > 100 || days > 365 || maxUses > 1000000) {
    throw new AppError(400, 'Mã cần 3–40 ký tự hợp lệ. Mức giảm tối đa 100%, hiệu lực tối đa 365 ngày và tối đa 1.000.000 lượt.');
  }
  try {
    await pool.query(
      `INSERT INTO promotions (code, discount_percent, discount_target, starts_at, ends_at, max_uses)
       VALUES (?, ?, 'shipping', NOW(), DATE_ADD(NOW(), INTERVAL ? DAY), ?)`, [code, percent, days, maxUses],
    );
  } catch (error) {
    if (error.code === 'ER_DUP_ENTRY') throw new AppError(409, 'Mã đã được sử dụng.');
    throw error;
  }
  res.status(201).json({ code });
}));

router.patch('/shipping-vouchers/:code', allowRoles('admin'), asyncHandler(async (req, res) => {
  if (typeof req.body.active !== 'boolean') throw new AppError(400, 'Trạng thái mã không hợp lệ.');
  const [result] = await pool.query(
    "UPDATE promotions SET active = ? WHERE code = ? AND seller_id IS NULL AND discount_target = 'shipping'",
    [req.body.active, req.params.code],
  );
  if (!result.affectedRows) throw new AppError(404, 'Không tìm thấy voucher vận chuyển.');
  res.json({ active: req.body.active });
}));

router.get('/users', asyncHandler(async (req, res) => {
  const publicId = typeof req.query.public_id === 'string' ? req.query.public_id.trim().toUpperCase() : '';
  const [rows] = await pool.query(
    `SELECT id,public_id,name,email,phone,role,created_at FROM users ${publicId ? 'WHERE public_id = ?' : ''} ORDER BY created_at DESC LIMIT 500`,
    publicId ? [publicId] : [],
  );
  res.json(rows);
}));

router.patch('/users/:id/role', allowRoles('admin'), asyncHandler(async (req, res) => {
  const id = positiveInt(req.params.id, 'id');
  const role = String(req.body.role || '');
  if (!['customer','seller','staff','manager','admin'].includes(role)) throw new AppError(400, 'Vai trò không hợp lệ');
  if (id === Number(req.user.id)) throw new AppError(409, 'Không thể tự đổi vai trò tài khoản đang đăng nhập');
  const conn = await pool.getConnection();
  let releasePhoneLock;
  let before;
  try {
    await conn.beginTransaction();
    const [[target]] = await conn.query('SELECT role, phone FROM users WHERE id = ? FOR UPDATE', [id]);
    if (!target) throw new AppError(404, 'Không tìm thấy tài khoản');
    before = target.role;
    if (role === 'seller') {
      const [[shop]] = await conn.query('SELECT user_id FROM seller_profiles WHERE user_id = ?', [id]);
      if (!shop) throw new AppError(409, 'Tài khoản cần có hồ sơ gian hàng trước khi được cấp vai trò người bán.');
      const phoneLock = await lockUniqueSellerPhone(conn, target.phone, id);
      releasePhoneLock = phoneLock.release;
    }
    await conn.query('UPDATE users SET role_revision=role_revision+IF(role<>?,1,0), role=? WHERE id=?', [role,role,id]);
    await conn.commit();
  } catch (error) {
    await conn.rollback();
    throw error;
  } finally {
    if (releasePhoneLock) await releasePhoneLock();
    conn.release();
  }
  if (before && before.role !== role) await recordAdminAudit(pool, req.user.id, 'user_role_changed', 'user', id, `Vai trò đổi từ ${before.role} sang ${role}.`);
  res.json({ id, role });
}));

router.get('/products', asyncHandler(async (_req,res)=>{
  const [rows]=await pool.query(`SELECT p.id,p.name,p.price,p.stock,p.unit,p.is_active,p.created_at,c.name category_name,u.name seller_name FROM products p LEFT JOIN categories c ON c.id=p.category_id LEFT JOIN users u ON u.id=p.seller_id ORDER BY p.created_at DESC LIMIT 500`);
  res.json(rows.map((row)=>({...row,is_active:Boolean(row.is_active)})));
}));

router.get('/product-reports', asyncHandler(async (req, res) => {
  const status = String(req.query.status || 'pending');
  if (!['pending', 'reviewed', 'dismissed', 'all'].includes(status)) throw new AppError(400, 'Trạng thái báo cáo không hợp lệ.');
  const [rows] = await pool.query(
    `SELECT r.id, r.product_id, p.name product_name, r.user_id, u.name reporter_name,
            r.reason, r.details, r.status, r.staff_note, r.created_at, r.reviewed_at
     FROM product_content_reports r JOIN products p ON p.id = r.product_id JOIN users u ON u.id = r.user_id
     ${status === 'all' ? '' : 'WHERE r.status = ?'} ORDER BY r.created_at DESC LIMIT 200`,
    status === 'all' ? [] : [status],
  );
  res.json(rows);
}));

router.patch('/product-reports/:id', asyncHandler(async (req, res) => {
  const id = positiveInt(req.params.id, 'report_id');
  const status = String(req.body.status || '');
  const staffNote = typeof req.body.staff_note === 'string' ? req.body.staff_note.trim() : '';
  if (!['reviewed', 'dismissed'].includes(status) || staffNote.length > 1000) {
    throw new AppError(400, 'Trạng thái hoặc ghi chú xử lý báo cáo không hợp lệ.');
  }
  const [result] = await pool.query(
    "UPDATE product_content_reports SET status = ?, staff_note = ?, reviewed_at = NOW(), reviewed_by = ? WHERE id = ? AND status = 'pending'",
    [status, staffNote || null, req.user.id, id],
  );
  if (!result.affectedRows) throw new AppError(404, 'Báo cáo không tồn tại hoặc đã được xử lý.');
  await recordAdminAudit(pool, req.user.id, 'product_report_reviewed', 'product_report', id, `Báo cáo sản phẩm được ${status === 'reviewed' ? 'xác nhận' : 'bỏ qua'}.`);
  res.json({ id, status });
}));

router.get('/products/:id/moderation', asyncHandler(async (req, res) => {
  const id = positiveInt(req.params.id, 'id');
  const [rows] = await pool.query(
    `SELECT e.id, e.is_active, e.reason, e.created_at, u.name AS actor_name
     FROM product_moderation_events e JOIN users u ON u.id = e.actor_id
     WHERE e.product_id = ? ORDER BY e.id DESC LIMIT 30`, [id],
  );
  res.json(rows);
}));

router.patch('/products/:id/visibility', allowRoles('admin'), asyncHandler(async (req, res) => {
  const id = positiveInt(req.params.id, 'id');
  const active = req.body.is_active;
  const reason = typeof req.body.reason === 'string' ? req.body.reason.trim() : '';
  if (typeof active !== 'boolean' || reason.length < 5 || reason.length > 500) {
    throw new AppError(400, 'Chọn trạng thái và nhập lý do từ 5 đến 500 ký tự.');
  }
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const [[item]] = await conn.query('SELECT id, name, seller_id, is_active FROM products WHERE id = ? FOR UPDATE', [id]);
    if (!item) throw new AppError(404, 'Không tìm thấy sản phẩm.');
    if (!!item.is_active !== active) {
      await conn.query('UPDATE products SET is_active = ? WHERE id = ?', [active, id]);
      await conn.query('INSERT INTO product_moderation_events (product_id, actor_id, is_active, reason) VALUES (?,?,?,?)',
        [id, req.user.id, active, reason]);
      await recordAdminAudit(conn, req.user.id, active ? 'product_reactivated' : 'product_hidden', 'product', id,
        `${active ? 'Mở bán lại' : 'Tạm ẩn'} sản phẩm “${item.name}”: ${reason}`);
      if (item.seller_id) await notifyUser(conn, item.seller_id, {
        type: 'system', title: active ? 'Sản phẩm đã được mở bán lại' : 'Sản phẩm bị tạm ẩn',
        message: `${item.name}: ${reason}`,
      });
    }
    await conn.commit();
    res.json({ id, is_active: active });
  } catch (error) {
    await conn.rollback();
    throw error;
  } finally {
    conn.release();
  }
}));

router.get('/reviews', asyncHandler(async(_req,res)=>{
  const [rows]=await pool.query(`SELECT r.id,r.rating,r.comment,r.created_at,u.name customer_name,p.name product_name FROM reviews r JOIN users u ON u.id=r.user_id JOIN products p ON p.id=r.product_id ORDER BY r.created_at DESC LIMIT 500`);
  res.json(rows);
}));

router.delete('/reviews/:id', allowRoles('admin'), asyncHandler(async(req,res)=>{
  const id = positiveInt(req.params.id,'id');
  const [r]=await pool.query('DELETE FROM reviews WHERE id=?',[id]);
  if(!r.affectedRows) throw new AppError(404,'Không tìm thấy đánh giá');
  await recordAdminAudit(pool, req.user.id, 'review_deleted', 'review', id, 'Đã xóa đánh giá vi phạm chính sách.');
  res.json({message:'Đã xóa đánh giá'});
}));

router.get('/sellers', allowRoles('admin'), asyncHandler(async (req, res) => {
  const status = String(req.query.status || 'pending');
  if (!['pending', 'needs_update', 'approved', 'rejected', 'suspended', 'all'].includes(status)) {
    throw new AppError(400, 'Trạng thái hồ sơ không hợp lệ');
  }
  const where = status === 'all' ? '' : 'WHERE sp.status = ?';
  const params = status === 'all' ? [] : [status];
  const [rows] = await pool.query(
    `SELECT sp.user_id, sp.farm_name, sp.farm_address, sp.status, sp.created_at,
            sp.reviewed_at, sp.reviewed_by, sp.review_note,
            sp.citizen_id, sp.citizen_card_date, sp.id_card_front_url, sp.id_card_back_url,
            sp.bank_account_name, sp.bank_name, sp.bank_account_no, sp.tax_id,
            u.name AS representative_name, u.email, u.phone
     FROM seller_profiles sp JOIN users u ON u.id = sp.user_id
     ${where} ORDER BY FIELD(sp.status, 'pending', 'needs_update', 'rejected', 'approved', 'suspended'), sp.created_at DESC`,
    params,
  );
  await Promise.all(rows.map(row => recordAdminAudit(pool, req.user.id, 'seller_documents_viewed', 'seller', row.user_id,
    `Quản trị viên xem hồ sơ định danh của gian hàng “${row.farm_name}”.`)));
  res.set('Cache-Control', 'private, no-store').json(rows.map(row => ({ ...row,
    citizen_id: decryptSensitive(row.citizen_id),
    id_card_front_url: decryptSensitive(row.id_card_front_url),
    id_card_back_url: decryptSensitive(row.id_card_back_url),
    bank_account_name: decryptSensitive(row.bank_account_name),
    bank_name: decryptSensitive(row.bank_name),
    bank_account_no: decryptSensitive(row.bank_account_no),
    tax_id: decryptSensitive(row.tax_id),
  })));
}));

router.patch('/sellers/:id/status', allowRoles('admin'), asyncHandler(async (req, res) => {
  const userId = positiveInt(req.params.id, 'id');
  const status = String(req.body.status || '');
  const note = req.body.note == null ? null : String(req.body.note).trim();
  if (!['approved', 'rejected', 'needs_update', 'suspended'].includes(status)) throw new AppError(400, 'Trạng thái hồ sơ không hợp lệ.');
  if (note && note.length > 1000) throw new AppError(400, 'Ghi chú tối đa 1000 ký tự');
  if (['rejected', 'needs_update', 'suspended'].includes(status) && (!note || note.length < 3)) {
    throw new AppError(400, 'Nhập lý do từ chối, yêu cầu bổ sung hoặc tạm khóa (ít nhất 3 ký tự).');
  }

  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const [[profile]] = await conn.query('SELECT user_id, farm_name, status, citizen_id, id_card_front_url, id_card_back_url FROM seller_profiles WHERE user_id = ? FOR UPDATE', [userId]);
    if (!profile) throw new AppError(404, 'Không tìm thấy hồ sơ gian hàng');
    if (status === 'approved') {
      if (!/^\d{12}$/.test(String(decryptSensitive(profile.citizen_id) || '')) || !profile.id_card_front_url || !profile.id_card_back_url) {
        throw new AppError(409, 'Chưa thể duyệt: hồ sơ cần có số CCCD 12 chữ số và ảnh rõ cả hai mặt.');
      }
      const [[certificate]] = await conn.query(
        `SELECT status, document_kind, certificate_number, issued_by, issued_at, expires_at, exemption_basis
         FROM seller_food_safety_certificates WHERE seller_id = ? FOR UPDATE`, [userId]);
      if (!certificate || certificate.status !== 'verified') {
        throw new AppError(409, 'Chưa thể duyệt: cần xác minh giấy ATTP hoặc căn cứ miễn trước.');
      }
      if (certificate.expires_at && new Date(certificate.expires_at).getTime() < new Date().setHours(0, 0, 0, 0)) {
        throw new AppError(409, 'Chứng nhận ATTP đã hết hạn, yêu cầu người bán cập nhật hồ sơ.');
      }
      if (certificate.document_kind === 'exemption' && !certificate.exemption_basis) {
        throw new AppError(409, 'Hồ sơ miễn chứng nhận thiếu căn cứ pháp lý đã ghi nhận.');
      }
      if (certificate.document_kind === 'certificate' && (!certificate.certificate_number || !certificate.issued_by || !certificate.issued_at)) {
        throw new AppError(409, 'Giấy ATTP thiếu số, cơ quan cấp hoặc ngày cấp.');
      }
    }
    if (status === 'suspended' && profile.status !== 'approved') throw new AppError(409, 'Chỉ có thể tạm khóa gian hàng đã được duyệt.');
    if (status !== 'suspended' && !['pending', 'needs_update', 'rejected'].includes(profile.status)
      && !(profile.status === 'suspended' && status === 'approved')) {
      throw new AppError(409, 'Trạng thái hiện tại không cho phép quyết định này.');
    }
    await conn.query(
      'UPDATE seller_profiles SET status = ?, reviewed_at = NOW(), reviewed_by = ?, review_note = ? WHERE user_id = ?',
      [status, req.user.id, note || null, userId],
    );

    const notifTitle = status === 'approved' ? 'Gian hàng đã được phê duyệt thành công'
      : status === 'suspended' ? 'Gian hàng đã bị tạm khóa'
        : status === 'needs_update' ? 'Hồ sơ gian hàng cần bổ sung' : 'Hồ sơ gian hàng chưa được duyệt';
    const notifMsg = status === 'approved'
      ? `Chúc mừng! Hồ sơ xác thực CCCD và gian hàng "${profile.farm_name}" của bạn đã được phê duyệt. Bạn đã có thể bắt đầu đăng bán sản phẩm.`
      : status === 'suspended'
        ? `Gian hàng "${profile.farm_name}" tạm dừng hoạt động. Lý do: ${note}`
        : `Hồ sơ gian hàng "${profile.farm_name}" ${status === 'needs_update' ? 'cần được bổ sung' : 'chưa được duyệt'}. Lý do: ${note}. Vui lòng cập nhật hồ sơ người bán.`;

    await conn.query(
      'INSERT INTO notifications(user_id, type, title, message) VALUES(?, ?, ?, ?)',
      [userId, status === 'approved' ? 'seller_approved' : 'seller_review', notifTitle, notifMsg],
    );
    await recordAdminAudit(conn, req.user.id, `seller_${status}`, 'seller', userId,
      `Hồ sơ gian hàng “${profile.farm_name}” chuyển sang ${status}.${note ? ` Lý do: ${note}` : ''}`);

    await conn.commit();
    res.json({ user_id: userId, status, reviewed_at: new Date().toISOString(), review_note: note || null });
  } catch (error) {
    await conn.rollback();
    throw error;
  } finally {
    conn.release();
  }
}));

router.get('/food-safety-certificates', allowRoles('admin'), asyncHandler(async (req, res) => {
  const status = String(req.query.status || 'pending');
  if (!['pending', 'verified', 'rejected', 'all'].includes(status)) {
    throw new AppError(400, 'Trạng thái chứng chỉ không hợp lệ.');
  }
  const where = status === 'all' ? '' : 'WHERE c.status = ?';
  const params = status === 'all' ? [] : [status];
  const [rows] = await pool.query(
    `SELECT c.id, c.seller_id, c.file_name, c.mime_type, c.file_size, c.document_kind, c.certificate_number, c.issued_by,
            c.issued_at, c.expires_at, c.exemption_basis, c.status, c.review_note, c.reviewed_at, c.created_at, c.updated_at,
            sp.farm_name, sp.farm_address, u.name AS representative_name, u.email, u.phone
     FROM seller_food_safety_certificates c
     JOIN seller_profiles sp ON sp.user_id = c.seller_id
     JOIN users u ON u.id = c.seller_id
     ${where}
     ORDER BY FIELD(c.status, 'pending', 'rejected', 'verified'), c.updated_at DESC`,
    params,
  );
  res.json(rows);
}));

router.get('/food-safety-certificates/:sellerId/file', allowRoles('admin'), asyncHandler(async (req, res) => {
  const sellerId = positiveInt(req.params.sellerId, 'sellerId');
  const [[cert]] = await pool.query(
    'SELECT file_name, mime_type, file_data FROM seller_food_safety_certificates WHERE seller_id = ?',
    [sellerId],
  );
  if (!cert) throw new AppError(404, 'Không tìm thấy tệp chứng chỉ.');
  await recordAdminAudit(pool, req.user.id, 'seller_food_safety_document_viewed', 'seller', sellerId,
    'Quản trị viên xem tệp chứng từ an toàn thực phẩm.');
  res
    .type(cert.mime_type)
    .set('X-Content-Type-Options', 'nosniff')
    .set('Cache-Control', 'private, no-store')
    .set('Content-Disposition', `inline; filename="${encodeURIComponent(cert.file_name)}"`)
    .send(decryptBuffer(cert.file_data));
}));

router.patch('/food-safety-certificates/:sellerId/status', allowRoles('admin'), asyncHandler(async (req, res) => {
  const sellerId = positiveInt(req.params.sellerId, 'sellerId');
  const status = String(req.body.status || '');
  const note = req.body.note == null ? null : String(req.body.note).trim();
  if (!['verified', 'rejected'].includes(status)) {
    throw new AppError(400, 'Chọn xác minh hoặc từ chối chứng chỉ.');
  }
  if (status === 'rejected' && (!note || note.length < 3)) {
    throw new AppError(400, 'Vui lòng nhập lý do từ chối (ít nhất 3 ký tự).');
  }
  if (note && note.length > 1000) {
    throw new AppError(400, 'Ghi chú tối đa 1000 ký tự.');
  }

  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const [[cert]] = await conn.query(
      `SELECT c.id, sp.farm_name FROM seller_food_safety_certificates c
       LEFT JOIN seller_profiles sp ON sp.user_id = c.seller_id
       WHERE c.seller_id = ? FOR UPDATE`,
      [sellerId],
    );
    if (!cert) throw new AppError(404, 'Gian hàng chưa nộp chứng chỉ an toàn thực phẩm.');

    await conn.query(
      `UPDATE seller_food_safety_certificates
       SET status = ?, review_note = ?, reviewed_by = ?, reviewed_at = NOW()
       WHERE seller_id = ?`,
      [status, note || null, req.user.id, sellerId],
    );

    const title = status === 'verified'
      ? 'Chứng chỉ An toàn thực phẩm đã được xác minh'
      : 'Chứng chỉ An toàn thực phẩm chưa được duyệt';
    const message = status === 'verified'
      ? `Chứng chỉ an toàn thực phẩm của gian hàng "${cert.farm_name || 'cửa hàng'}" đã được xác minh và hiển thị cho người mua.`
      : `Chứng chỉ an toàn thực phẩm bị từ chối. Lý do: ${note}. Vui lòng tải lại chứng chỉ rõ nét hơn trong Hồ sơ người bán.`;

    await conn.query(
      'INSERT INTO notifications(user_id, type, title, message) VALUES (?, ?, ?, ?)',
      [sellerId, status === 'verified' ? 'food_safety_verified' : 'food_safety_rejected', title, message],
    );
    await recordAdminAudit(conn, req.user.id, status === 'verified' ? 'food_safety_verified' : 'food_safety_rejected', 'seller', sellerId,
      `${status === 'verified' ? 'Xác minh' : 'Từ chối'} chứng chỉ ATTP của gian hàng “${cert.farm_name || 'cửa hàng'}”.${note ? ` Ghi chú: ${note}` : ''}`);
    await conn.commit();
    res.json({ seller_id: sellerId, status, review_note: note || null, reviewed_at: new Date().toISOString() });
  } catch (error) {
    await conn.rollback();
    throw error;
  } finally {
    conn.release();
  }
}));

router.get('/product-food-safety-certificates', asyncHandler(async (req, res) => {
  const status = String(req.query.status || 'pending');
  if (!['pending', 'verified', 'rejected', 'all'].includes(status)) throw new AppError(400, 'Trạng thái minh chứng không hợp lệ.');
  const [rows] = await pool.query(
    `SELECT c.id, c.product_id, c.seller_id, c.file_name, c.mime_type, c.file_size, c.status, c.review_note,
            c.reviewed_at, c.created_at, c.updated_at, p.name product_name, p.description product_description,
            p.price product_price, p.unit product_unit, p.origin product_origin, p.region product_region,
            p.harvest_date product_harvest_date, p.storage_condition product_storage_condition,
            p.traceability_code product_traceability_code, p.certification product_claimed_certification,
            cat.name category_name, sp.farm_name,
            u.name representative_name, u.email, u.public_id
     FROM product_food_safety_certificates c JOIN products p ON p.id = c.product_id
     LEFT JOIN categories cat ON cat.id = p.category_id
     LEFT JOIN seller_profiles sp ON sp.user_id = c.seller_id JOIN users u ON u.id = c.seller_id
     ${status === 'all' ? '' : 'WHERE c.status = ?'} ORDER BY FIELD(c.status, 'pending', 'rejected', 'verified'), c.updated_at DESC LIMIT 300`,
    status === 'all' ? [] : [status],
  );
  res.json(rows);
}));

router.get('/product-food-safety-certificates/:id/file', asyncHandler(async (req, res) => {
  const id = positiveInt(req.params.id, 'certificate_id');
  const [[certificate]] = await pool.query(
    'SELECT file_name, mime_type, file_data FROM product_food_safety_certificates WHERE id = ?', [id],
  );
  if (!certificate) throw new AppError(404, 'Không tìm thấy minh chứng ATTP của sản phẩm.');
  res.type(certificate.mime_type).set('X-Content-Type-Options', 'nosniff')
    .set('Cache-Control', 'private, no-store')
    .set('Content-Disposition', `inline; filename="${encodeURIComponent(certificate.file_name)}"`)
    .send(certificate.file_data);
}));

router.patch('/product-food-safety-certificates/:id/status', asyncHandler(async (req, res) => {
  const id = positiveInt(req.params.id, 'certificate_id');
  const status = String(req.body.status || '');
  const note = typeof req.body.note === 'string' ? req.body.note.trim() : '';
  if (!['verified', 'rejected'].includes(status)) throw new AppError(400, 'Chọn xác minh hoặc từ chối minh chứng.');
  if (status === 'rejected' && note.length < 3) throw new AppError(400, 'Nhập lý do từ chối (ít nhất 3 ký tự).');
  if (note.length > 1000) throw new AppError(400, 'Ghi chú tối đa 1000 ký tự.');
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const [[certificate]] = await conn.query(
      `SELECT c.id, c.product_id, c.seller_id, p.name product_name, p.category_id product_category_id, p.unit product_unit,
              p.description product_description, p.origin product_origin, p.region product_region,
              DATE_FORMAT(p.harvest_date, '%Y-%m-%d') product_harvest_date,
              p.storage_condition product_storage_condition, sp.farm_name
       FROM product_food_safety_certificates c JOIN products p ON p.id = c.product_id
       LEFT JOIN seller_profiles sp ON sp.user_id = c.seller_id WHERE c.id = ? FOR UPDATE`, [id],
    );
    if (!certificate) throw new AppError(404, 'Không tìm thấy minh chứng ATTP.');
    if (status === 'verified') {
      const harvestDate = String(certificate.product_harvest_date || '');
      const validHarvestDate = /^\d{4}-\d{2}-\d{2}$/.test(harvestDate)
        && harvestDate <= new Date().toISOString().slice(0, 10);
      if (String(certificate.product_name || '').trim().length < 2 || !certificate.product_category_id
        || String(certificate.product_unit || '').trim().length < 1
        || String(certificate.product_description || '').trim().length < 10
        || String(certificate.product_origin || '').trim().length < 2 || String(certificate.product_region || '').trim().length < 2
        || !validHarvestDate || String(certificate.product_storage_condition || '').trim().length < 3) {
        throw new AppError(409, 'Chưa thể duyệt: người bán cần hoàn thiện tên, danh mục, đơn vị, mô tả, nguồn gốc, khu vực, ngày thu hoạch và điều kiện bảo quản.');
      }
    }
    await conn.query(
      `UPDATE product_food_safety_certificates SET status = ?, review_note = ?, reviewed_by = ?, reviewed_at = NOW() WHERE id = ?`,
      [status, note || null, req.user.id, id],
    );
    await notifyUser(conn, certificate.seller_id, {
      type: status === 'verified' ? 'product_food_safety_verified' : 'product_food_safety_rejected',
      title: status === 'verified' ? 'Minh chứng ATTP sản phẩm đã được xác minh' : 'Minh chứng ATTP sản phẩm cần cập nhật',
      message: `${certificate.product_name}${note ? ` · ${note}` : ''}`,
    });
    await recordAdminAudit(conn, req.user.id, `product_food_safety_${status}`, 'product', certificate.product_id,
      `${status === 'verified' ? 'Xác minh' : 'Từ chối'} minh chứng ATTP của “${certificate.product_name}” (${certificate.farm_name || 'gian hàng'}).${note ? ` Ghi chú: ${note}` : ''}`);
    await conn.commit();
    res.json({ id, product_id: certificate.product_id, status, review_note: note || null });
  } catch (error) {
    await conn.rollback();
    throw error;
  } finally {
    conn.release();
  }
}));

router.get('/product-batches', asyncHandler(async (req, res) => {
  const status = String(req.query.status || 'pending');
  if (!['pending', 'approved', 'rejected', 'recalled', 'expired', 'all'].includes(status)) {
    throw new AppError(400, 'Trạng thái lô hàng không hợp lệ.');
  }
  const [rows] = await pool.query(
    `SELECT b.id, b.batch_code, b.product_id, b.harvest_date, b.expiry_date, b.quality_standard,
            b.region, b.storage_condition, b.notes, b.quantity, b.remaining_quantity, b.status,
            b.review_note, b.reviewed_at, b.created_at, p.name AS product_name, p.unit,
            p.stock AS product_stock, sp.farm_name, u.name AS seller_name, u.public_id AS seller_public_id,
            (SELECT c.status FROM product_food_safety_certificates c WHERE c.product_id = COALESCE(p.variant_parent_id, p.id) LIMIT 1) AS product_food_safety_status
     FROM product_batches b JOIN products p ON p.id = b.product_id
     LEFT JOIN seller_profiles sp ON sp.user_id = p.seller_id LEFT JOIN users u ON u.id = p.seller_id
     WHERE b.is_legacy = FALSE ${status === 'all' ? '' : 'AND b.status = ?'}
     ORDER BY FIELD(b.status, 'pending', 'approved', 'rejected', 'recalled', 'expired'), b.created_at DESC LIMIT 500`,
    status === 'all' ? [] : [status],
  );
  res.json(rows);
}));

router.patch('/product-batches/:id/status', asyncHandler(async (req, res) => {
  const id = positiveInt(req.params.id, 'batch_id');
  const status = String(req.body.status || '');
  const note = typeof req.body.note === 'string' ? req.body.note.trim() : '';
  if (!['approved', 'rejected', 'recalled'].includes(status)) throw new AppError(400, 'Chọn duyệt, từ chối hoặc thu hồi lô.');
  if (status !== 'approved' && note.length < 3) throw new AppError(400, 'Nhập lý do (ít nhất 3 ký tự).');
  if (note.length > 1000) throw new AppError(400, 'Ghi chú tối đa 1000 ký tự.');
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const [[initial]] = await conn.query('SELECT product_id FROM product_batches WHERE id = ?', [id]);
    if (!initial) throw new AppError(404, 'Không tìm thấy lô hàng.');
    const [[product]] = await conn.query(
      `SELECT p.id, p.name, p.stock, p.seller_id,
       (SELECT c.status FROM product_food_safety_certificates c WHERE c.product_id = COALESCE(p.variant_parent_id, p.id) LIMIT 1) AS food_safety_status,
       (SELECT sp.status FROM seller_profiles sp WHERE sp.user_id = p.seller_id LIMIT 1) AS seller_status
       FROM products p WHERE p.id = ? FOR UPDATE`, [initial.product_id],
    );
    const [[batch]] = await conn.query(
      `SELECT id, batch_code, product_id, quantity, remaining_quantity, status, expiry_date, is_legacy
       FROM product_batches WHERE id = ? FOR UPDATE`, [id],
    );
    if (!batch || batch.is_legacy) throw new AppError(404, 'Không tìm thấy lô cần duyệt.');
    if (status === 'approved') {
      if (batch.status !== 'pending') throw new AppError(409, 'Chỉ duyệt lô đang chờ xem xét.');
      if (product.seller_id && (product.food_safety_status !== 'verified' || product.seller_status !== 'approved')) {
        throw new AppError(409, 'Chỉ duyệt lô khi gian hàng và minh chứng ATTP của sản phẩm đã được xác minh.');
      }
      if (batch.expiry_date && new Date(batch.expiry_date).toISOString().slice(0, 10) < new Date().toISOString().slice(0, 10)) {
        throw new AppError(409, 'Không thể duyệt lô đã hết hạn.');
      }
      await conn.query(
        `UPDATE product_batches SET status = 'approved', remaining_quantity = quantity,
         review_note = NULL, reviewed_by = ?, reviewed_at = NOW() WHERE id = ?`, [req.user.id, id],
      );
      await conn.query('UPDATE products SET stock = stock + ? WHERE id = ?', [batch.quantity, product.id]);
      await conn.query(
        'INSERT INTO inventory_logs (product_id, change_qty, stock_after, reason, user_id) VALUES (?,?,?,?,?)',
        [product.id, batch.quantity, Number(product.stock) + Number(batch.quantity), `Duyệt lô ${batch.batch_code}`, req.user.id],
      );
    } else if (status === 'rejected') {
      if (batch.status !== 'pending') throw new AppError(409, 'Chỉ từ chối lô đang chờ xem xét.');
      await conn.query(
        `UPDATE product_batches SET status = 'rejected', remaining_quantity = 0,
         review_note = ?, reviewed_by = ?, reviewed_at = NOW() WHERE id = ?`, [note, req.user.id, id],
      );
    } else {
      if (batch.status !== 'approved') throw new AppError(409, 'Chỉ thu hồi lô đã duyệt.');
      const recalled = Number(batch.remaining_quantity);
      await conn.query(
        `UPDATE product_batches SET status = 'recalled', remaining_quantity = 0,
         review_note = ?, reviewed_by = ?, reviewed_at = NOW() WHERE id = ?`, [note, req.user.id, id],
      );
      if (recalled) {
        const stockAfter = Math.max(0, Number(product.stock) - recalled);
        await conn.query('UPDATE products SET stock = ? WHERE id = ?', [stockAfter, product.id]);
        await conn.query(
          'INSERT INTO inventory_logs (product_id, change_qty, stock_after, reason, user_id) VALUES (?,?,?,?,?)',
          [product.id, -recalled, stockAfter, `Thu hồi lô ${batch.batch_code}`, req.user.id],
        );
      }
    }
    const [[details]] = await conn.query('SELECT id, name, seller_id FROM products WHERE id = ?', [product.id]);
    const title = status === 'approved' ? 'Lô hàng đã được duyệt' : status === 'rejected' ? 'Lô hàng cần cập nhật' : 'Lô hàng đã bị thu hồi';
    if (details.seller_id) await notifyUser(conn, details.seller_id, {
      type: `product_batch_${status}`, title,
      message: `${details.name} · ${batch.batch_code}${note ? ` · ${note}` : ''}`,
    });
    await recordAdminAudit(conn, req.user.id, `product_batch_${status}`, 'product_batch', id,
      `${status === 'approved' ? 'Duyệt' : status === 'rejected' ? 'Từ chối' : 'Thu hồi'} lô ${batch.batch_code} của “${details.name}”.${note ? ` Lý do: ${note}` : ''}`);
    await conn.commit();
    res.json({ id, status, review_note: note || null });
  } catch (error) {
    await conn.rollback();
    throw error;
  } finally {
    conn.release();
  }
}));

module.exports = router;
