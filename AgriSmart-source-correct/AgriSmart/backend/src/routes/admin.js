const router = require('express').Router();
const pool = require('../db');
const { auth, allowRoles } = require('../middleware');
const AppError = require('../lib/AppError');
const asyncHandler = require('../lib/asyncHandler');
const { notifyUser } = require('../services/notificationService');
const { positiveInt } = require('../lib/validate');

router.use(auth(), allowRoles('admin', 'manager'));

router.get('/operations-queue', asyncHandler(async (req, res) => {
  const [[queue]] = await pool.query(`SELECT
    (SELECT COUNT(*) FROM seller_profiles WHERE status = 'pending') AS seller_apps,
    (SELECT COUNT(*) FROM seller_food_safety_certificates WHERE status = 'pending') AS food_safety_certs,
    (SELECT COUNT(*) FROM orders WHERE status = 'pending') AS pending_orders,
    (SELECT COUNT(*) FROM orders WHERE status = 'pending' AND payment_method = 'banking'
      AND payment_status = 'unpaid' AND bank_transfer_claimed_at IS NOT NULL) AS bank_claims,
    (SELECT COUNT(*) FROM complaints WHERE status IN ('submitted','investigating','undetermined')) AS complaints,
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
  if (role === 'seller') {
    const [[shop]] = await pool.query('SELECT user_id FROM seller_profiles WHERE user_id = ?', [id]);
    if (!shop) throw new AppError(409, 'Tài khoản cần có hồ sơ gian hàng trước khi được cấp vai trò người bán.');
  }
  const [r] = await pool.query('UPDATE users SET role_revision=role_revision+IF(role<>?,1,0), role=? WHERE id=?', [role,role,id]);
  if (!r.affectedRows) throw new AppError(404, 'Không tìm thấy tài khoản');
  res.json({ id, role });
}));

router.get('/products', asyncHandler(async (_req,res)=>{
  const [rows]=await pool.query(`SELECT p.id,p.name,p.price,p.stock,p.unit,p.is_active,p.created_at,c.name category_name,u.name seller_name FROM products p LEFT JOIN categories c ON c.id=p.category_id LEFT JOIN users u ON u.id=p.seller_id ORDER BY p.created_at DESC LIMIT 500`);
  res.json(rows.map((row)=>({...row,is_active:Boolean(row.is_active)})));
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
  const [r]=await pool.query('DELETE FROM reviews WHERE id=?',[positiveInt(req.params.id,'id')]);
  if(!r.affectedRows) throw new AppError(404,'Không tìm thấy đánh giá');
  res.json({message:'Đã xóa đánh giá'});
}));

router.get('/sellers', asyncHandler(async (req, res) => {
  const status = String(req.query.status || 'pending');
  if (!['pending', 'approved', 'rejected', 'all'].includes(status)) {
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
     ${where} ORDER BY FIELD(sp.status, 'pending', 'approved', 'rejected'), sp.created_at DESC`,
    params,
  );
  res.json(rows);
}));

router.patch('/sellers/:id/status', asyncHandler(async (req, res) => {
  const userId = positiveInt(req.params.id, 'id');
  const status = String(req.body.status || '');
  const note = req.body.note == null ? null : String(req.body.note).trim();
  if (!['approved', 'rejected'].includes(status)) throw new AppError(400, 'Chọn duyệt hoặc từ chối hồ sơ');
  if (note && note.length > 1000) throw new AppError(400, 'Ghi chú tối đa 1000 ký tự');

  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const [[profile]] = await conn.query('SELECT user_id, farm_name, status FROM seller_profiles WHERE user_id = ? FOR UPDATE', [userId]);
    if (!profile) throw new AppError(404, 'Không tìm thấy hồ sơ gian hàng');
    if (profile.status !== 'pending') throw new AppError(409, 'Hồ sơ này không còn ở trạng thái chờ duyệt');
    await conn.query(
      'UPDATE seller_profiles SET status = ?, reviewed_at = NOW(), reviewed_by = ?, review_note = ? WHERE user_id = ?',
      [status, req.user.id, note || null, userId],
    );

    const notifTitle = status === 'approved' ? 'Gian hàng đã được phê duyệt thành công' : 'Hồ sơ Căn cước công dân chưa được duyệt';
    const notifMsg = status === 'approved'
      ? `Chúc mừng! Hồ sơ xác thực CCCD và gian hàng "${profile.farm_name}" của bạn đã được phê duyệt. Bạn đã có thể bắt đầu đăng bán sản phẩm.`
      : `Hồ sơ CCCD của bạn chưa được duyệt.${note ? ` Lý do: ${note}` : ''}. Vui lòng kiểm tra và cập nhật lại thông tin CCCD trong phần Hồ sơ người bán.`;

    await conn.query(
      'INSERT INTO notifications(user_id, type, title, message) VALUES(?, ?, ?, ?)',
      [userId, status === 'approved' ? 'seller_approved' : 'seller_rejected', notifTitle, notifMsg],
    );

    await conn.commit();
    res.json({ user_id: userId, status, reviewed_at: new Date().toISOString(), review_note: note || null });
  } catch (error) {
    await conn.rollback();
    throw error;
  } finally {
    conn.release();
  }
}));

router.get('/food-safety-certificates', asyncHandler(async (req, res) => {
  const status = String(req.query.status || 'pending');
  if (!['pending', 'verified', 'rejected', 'all'].includes(status)) {
    throw new AppError(400, 'Trạng thái chứng chỉ không hợp lệ.');
  }
  const where = status === 'all' ? '' : 'WHERE c.status = ?';
  const params = status === 'all' ? [] : [status];
  const [rows] = await pool.query(
    `SELECT c.id, c.seller_id, c.file_name, c.mime_type, c.file_size, c.status, c.review_note, c.reviewed_at, c.created_at, c.updated_at,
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

router.get('/food-safety-certificates/:sellerId/file', asyncHandler(async (req, res) => {
  const sellerId = positiveInt(req.params.sellerId, 'sellerId');
  const [[cert]] = await pool.query(
    'SELECT file_name, mime_type, file_data FROM seller_food_safety_certificates WHERE seller_id = ?',
    [sellerId],
  );
  if (!cert) throw new AppError(404, 'Không tìm thấy tệp chứng chỉ.');
  res
    .type(cert.mime_type)
    .set('X-Content-Type-Options', 'nosniff')
    .set('Cache-Control', 'private, no-store')
    .set('Content-Disposition', `inline; filename="${encodeURIComponent(cert.file_name)}"`)
    .send(cert.file_data);
}));

router.patch('/food-safety-certificates/:sellerId/status', asyncHandler(async (req, res) => {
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
    await conn.commit();
    res.json({ seller_id: sellerId, status, review_note: note || null, reviewed_at: new Date().toISOString() });
  } catch (error) {
    await conn.rollback();
    throw error;
  } finally {
    conn.release();
  }
}));

module.exports = router;
