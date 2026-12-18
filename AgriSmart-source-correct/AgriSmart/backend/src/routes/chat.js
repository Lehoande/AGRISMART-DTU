const router = require('express').Router();
const pool = require('../db');
const { auth, allowRoles } = require('../middleware');
const AppError = require('../lib/AppError');
const asyncHandler = require('../lib/asyncHandler');
const { positiveInt } = require('../lib/validate');
const { notifyUser } = require('../services/notificationService');
const { writePrivateFile, readPrivateFile, deletePrivateFile } = require('../services/privateFileStore');
const { createDirectUpload, readDirectUpload, deleteDirectUpload } = require('../services/directUploads');
const { publicFoodSafetyEligibility } = require('../lib/productFoodSafety');

router.use(auth(), allowRoles('customer', 'seller'));

const MAX_ATTACHMENT_BYTES = 4 * 1024 * 1024;
const ALLOWED_ATTACHMENTS = new Set([
  'image/jpeg', 'image/png', 'image/webp',
  'application/pdf', 'text/plain', 'text/csv',
  'application/msword', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.ms-excel', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
]);

function safeAttachment(value) {
  if (value === undefined || value === null) return null;
  const name = typeof value.name === 'string'
    ? value.name.normalize('NFC').replace(/[\\/\u0000-\u001f\u007f]/g, '').trim().slice(0, 180)
    : '';
  const mimeType = typeof value.mimeType === 'string' ? value.mimeType.toLowerCase().split(';')[0].trim() : '';
  const uploadId = typeof value.upload_id === 'string' ? value.upload_id.trim() : '';
  if (uploadId) {
    const size = Number(value.size);
    if (!name || !ALLOWED_ATTACHMENTS.has(mimeType) || !Number.isSafeInteger(size) || size < 1 || size > MAX_ATTACHMENT_BYTES) {
      throw new AppError(size > MAX_ATTACHMENT_BYTES ? 413 : 400, 'Tệp đính kèm không hợp lệ hoặc vượt giới hạn 4 MB.');
    }
    return { name, mimeType, uploadId, size };
  }
  const data = value.data;
  if (!name || !ALLOWED_ATTACHMENTS.has(mimeType) || typeof data !== 'string' || !data.length
      || data.length % 4 || !/^[A-Za-z0-9+/]+={0,2}$/.test(data)) {
    throw new AppError(400, 'Tệp đính kèm không hợp lệ hoặc định dạng chưa được hỗ trợ.');
  }
  if (data.length > Math.ceil(MAX_ATTACHMENT_BYTES / 3) * 4) throw new AppError(413, 'Tệp đính kèm tối đa 4 MB.');
  const buffer = Buffer.from(data, 'base64');
  if (!buffer.length || buffer.length > MAX_ATTACHMENT_BYTES) throw new AppError(413, 'Tệp đính kèm tối đa 4 MB.');
  const starts = (...bytes) => bytes.every((byte, index) => buffer[index] === byte);
  if ((mimeType === 'image/jpeg' && !starts(0xff, 0xd8, 0xff))
      || (mimeType === 'image/png' && !starts(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a))
      || (mimeType === 'image/webp' && (buffer.toString('ascii', 0, 4) !== 'RIFF' || buffer.toString('ascii', 8, 12) !== 'WEBP'))
      || (mimeType === 'application/pdf' && buffer.toString('ascii', 0, 5) !== '%PDF-')) {
    throw new AppError(400, 'Nội dung tệp không khớp với định dạng đã chọn.');
  }
  return { name, mimeType, data, buffer, size: buffer.length };
}

function validAttachmentBuffer(mimeType, buffer) {
  const starts = (...bytes) => bytes.every((byte, index) => buffer[index] === byte);
  return !((mimeType === 'image/jpeg' && !starts(0xff, 0xd8, 0xff))
      || (mimeType === 'image/png' && !starts(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a))
      || (mimeType === 'image/webp' && (buffer.toString('ascii', 0, 4) !== 'RIFF' || buffer.toString('ascii', 8, 12) !== 'WEBP'))
      || (mimeType === 'application/pdf' && buffer.toString('ascii', 0, 5) !== '%PDF-'));
}

async function touchPresence(db, userId) {
  await db.query(
    `INSERT INTO buyer_seller_chat_presence (user_id, last_seen_at) VALUES (?, CURRENT_TIMESTAMP)
     ON DUPLICATE KEY UPDATE last_seen_at = CURRENT_TIMESTAMP`, [Number(userId)],
  );
}

async function findConversation(db, id, userId) {
  const [[entry]] = await db.query(
    `SELECT c.id, c.updated_at, c.seller_id AS context_shop_id, sp.farm_name AS context_shop_name,
            c.context_product_id, p.name AS context_product_name,
            p.slug AS context_product_slug, c.context_order_id,
            u.id AS partner_id, u.name AS partner_name, u.public_id AS partner_public_id,
            CASE WHEN c.buyer_id = ? THEN 'seller' ELSE 'customer' END AS partner_role,
            CASE WHEN c.buyer_id = ? THEN sp.farm_name ELSE NULL END AS partner_shop_name,
            CASE WHEN c.buyer_id = ? THEN c.buyer_pinned_at IS NOT NULL ELSE c.seller_pinned_at IS NOT NULL END AS pinned,
            CASE WHEN c.buyer_id = ? THEN c.buyer_chat_muted_until ELSE c.seller_chat_muted_until END AS muted_until,
            CASE WHEN c.buyer_id = ? THEN c.seller_read_message_id ELSE c.buyer_read_message_id END AS partner_read_message_id,
            (SELECT COUNT(*) FROM buyer_seller_messages um
             WHERE um.conversation_id = c.id AND um.sender_id <> ?
               AND um.id > CASE WHEN c.buyer_id = ? THEN c.buyer_read_message_id ELSE c.seller_read_message_id END) AS unread_count,
            EXISTS(SELECT 1 FROM buyer_seller_blocks b WHERE b.blocker_id = ? AND b.blocked_id = u.id) AS blocked_by_me,
            EXISTS(SELECT 1 FROM buyer_seller_blocks b WHERE b.blocker_id = u.id AND b.blocked_id = ?) AS blocked_by_partner,
            EXISTS(SELECT 1 FROM buyer_seller_chat_presence pr WHERE pr.user_id = u.id
                   AND pr.last_seen_at >= CURRENT_TIMESTAMP - INTERVAL 45 SECOND) AS partner_online,
            EXISTS(SELECT 1 FROM buyer_seller_chat_typing_presence tp WHERE tp.conversation_id = c.id
                   AND tp.user_id = u.id AND tp.expires_at > CURRENT_TIMESTAMP) AS partner_is_typing
     FROM buyer_seller_conversations c
     JOIN users u ON u.id = CASE WHEN c.buyer_id = ? THEN c.seller_id ELSE c.buyer_id END
     LEFT JOIN seller_profiles sp ON sp.user_id = c.seller_id
     LEFT JOIN products p ON p.id = c.context_product_id
     WHERE c.id = ? AND (c.buyer_id = ? OR c.seller_id = ?)`,
    [userId, userId, userId, userId, userId, userId, userId, userId, userId, userId, id, userId, userId],
  );
  if (!entry) throw new AppError(404, 'Không tìm thấy cuộc trò chuyện.');
  return entry;
}

async function blockedBetween(db, a, b) {
  const [[row]] = await db.query(
    'SELECT EXISTS(SELECT 1 FROM buyer_seller_blocks WHERE blocker_id=? AND blocked_id=?) OR EXISTS(SELECT 1 FROM buyer_seller_blocks WHERE blocker_id=? AND blocked_id=?) AS blocked',
    [a, b, b, a],
  );
  return Boolean(row.blocked);
}

async function loadMessage(db, id, userId) {
  const [[message]] = await db.query(
    `SELECT m.id, m.body, m.created_at, (m.sender_id = ?) AS outgoing,
            CASE WHEN m.sender_id = ? THEN
              m.id <= CASE WHEN c.buyer_id = ? THEN c.seller_read_message_id ELSE c.buyer_read_message_id END
              ELSE FALSE END AS is_read,
            (m.image IS NOT NULL OR ((m.attachment_data IS NOT NULL OR m.attachment_storage_key IS NOT NULL) AND m.attachment_mime LIKE 'image/%')) AS has_image,
            (m.image IS NOT NULL OR m.attachment_data IS NOT NULL OR m.attachment_storage_key IS NOT NULL) AS has_attachment,
            m.attachment_name, m.attachment_mime, m.attachment_size
     FROM buyer_seller_messages m JOIN buyer_seller_conversations c ON c.id = m.conversation_id
     WHERE m.id = ? AND (c.buyer_id = ? OR c.seller_id = ?)`,
    [userId, userId, userId, id, userId, userId],
  );
  return message;
}

router.get('/', asyncHandler(async (req, res) => {
  const userId = req.user.id;
  await touchPresence(pool, userId);
  const [rows] = await pool.query(
    `SELECT c.id, c.updated_at, c.seller_id AS context_shop_id, sp.farm_name AS context_shop_name,
            c.context_product_id, p.name AS context_product_name,
            p.slug AS context_product_slug, c.context_order_id,
            u.id AS partner_id, u.name AS partner_name, u.public_id AS partner_public_id,
            CASE WHEN c.buyer_id = ? THEN 'seller' ELSE 'customer' END AS partner_role,
            CASE WHEN c.buyer_id = ? THEN sp.farm_name ELSE NULL END AS partner_shop_name,
            CASE WHEN c.buyer_id = ? THEN c.buyer_pinned_at IS NOT NULL ELSE c.seller_pinned_at IS NOT NULL END AS pinned,
            CASE WHEN c.buyer_id = ? THEN c.buyer_chat_muted_until ELSE c.seller_chat_muted_until END AS muted_until,
            (SELECT COUNT(*) FROM buyer_seller_messages um
             WHERE um.conversation_id = c.id AND um.sender_id <> ?
               AND um.id > CASE WHEN c.buyer_id = ? THEN c.buyer_read_message_id ELSE c.seller_read_message_id END) AS unread_count,
            EXISTS(SELECT 1 FROM buyer_seller_blocks b WHERE b.blocker_id = ? AND b.blocked_id = u.id) AS blocked_by_me,
            EXISTS(SELECT 1 FROM buyer_seller_blocks b WHERE b.blocker_id = u.id AND b.blocked_id = ?) AS blocked_by_partner,
            EXISTS(SELECT 1 FROM buyer_seller_chat_presence pr WHERE pr.user_id = u.id
                   AND pr.last_seen_at >= CURRENT_TIMESTAMP - INTERVAL 45 SECOND) AS partner_online,
            EXISTS(SELECT 1 FROM buyer_seller_chat_typing_presence tp WHERE tp.conversation_id = c.id
                   AND tp.user_id = u.id AND tp.expires_at > CURRENT_TIMESTAMP) AS partner_is_typing,
            CASE WHEN m.body <> '' THEN m.body
                 WHEN m.image IS NOT NULL OR m.attachment_mime LIKE 'image/%' THEN 'Ảnh'
                 WHEN m.attachment_name IS NOT NULL THEN m.attachment_name ELSE '' END AS last_message
     FROM buyer_seller_conversations c
     JOIN users u ON u.id = CASE WHEN c.buyer_id = ? THEN c.seller_id ELSE c.buyer_id END
     LEFT JOIN seller_profiles sp ON sp.user_id = c.seller_id
     LEFT JOIN products p ON p.id = c.context_product_id
     LEFT JOIN buyer_seller_messages m ON m.id = (
       SELECT MAX(m2.id) FROM buyer_seller_messages m2 WHERE m2.conversation_id = c.id
     )
     WHERE c.buyer_id = ? OR c.seller_id = ?
     ORDER BY (CASE WHEN c.buyer_id = ? THEN c.buyer_pinned_at ELSE c.seller_pinned_at END) IS NOT NULL DESC,
              c.updated_at DESC, c.id DESC LIMIT 100`,
    [userId, userId, userId, userId, userId, userId, userId, userId, userId, userId, userId, userId],
  );
  res.json(rows);
}));

router.get('/search', asyncHandler(async (req, res) => {
  const query = typeof req.query.q === 'string' ? req.query.q.trim().slice(0, 100) : '';
  if (query.length < 2) throw new AppError(400, 'Nhập ít nhất 2 ký tự để tìm trong hội thoại.');
  const clauses = ['(m.body LIKE ? OR m.attachment_name LIKE ?)'];
  const like = `%${query}%`;
  const params = [like, like];
  if (req.query.sender_id) { clauses.push('m.sender_id = ?'); params.push(positiveInt(req.query.sender_id, 'sender_id')); }
  if (req.query.product_id) { clauses.push('c.context_product_id = ?'); params.push(positiveInt(req.query.product_id, 'product_id')); }
  if (req.query.order_id) { clauses.push('c.context_order_id = ?'); params.push(positiveInt(req.query.order_id, 'order_id')); }
  for (const [key, operator] of [['from', '>='], ['to', '<=']]) {
    if (req.query[key]) {
      const value = String(req.query[key]);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || Number.isNaN(Date.parse(`${value}T00:00:00Z`))) throw new AppError(400, `Ngày ${key} chưa hợp lệ.`);
      clauses.push(`m.created_at ${operator} ?`);
      params.push(`${value} ${key === 'to' ? '23:59:59' : '00:00:00'}`);
    }
  }
  params.push(req.user.id, req.user.id);
  const [rows] = await pool.query(
    `SELECT m.id AS message_id, m.conversation_id, m.sender_id, u.name AS sender_name,
            m.body, m.attachment_name, m.created_at, c.context_product_id, p.name AS product_name,
            c.context_order_id
     FROM buyer_seller_messages m JOIN buyer_seller_conversations c ON c.id = m.conversation_id
     JOIN users u ON u.id = m.sender_id LEFT JOIN products p ON p.id = c.context_product_id
     WHERE (${clauses.join(' AND ')}) AND (c.buyer_id = ? OR c.seller_id = ?)
     ORDER BY m.id DESC LIMIT 100`, params,
  );
  res.json(rows);
}));

router.get('/unread', asyncHandler(async (req, res) => {
  const userId = req.user.id;
  const [[row]] = await pool.query(
    `SELECT COUNT(*) AS count FROM buyer_seller_conversations c
     JOIN buyer_seller_messages m ON m.conversation_id = c.id
       AND m.id > CASE WHEN c.buyer_id = ? THEN c.buyer_read_message_id ELSE c.seller_read_message_id END
       AND m.sender_id <> ?
     WHERE c.buyer_id = ? OR c.seller_id = ?`, [userId, userId, userId, userId],
  );
  res.json({ count: Number(row.count) });
}));

router.post('/by-product', asyncHandler(async (req, res) => {
  const productId = positiveInt(req.body.product_id, 'product_id');
  const [[product]] = await pool.query(
    `SELECT p.seller_id FROM products p
     JOIN seller_profiles s ON s.user_id = p.seller_id AND s.status = 'approved'
     JOIN users shop_user ON shop_user.id = s.user_id AND shop_user.role = 'seller'
     WHERE p.id = ? AND p.is_active = 1 AND ${publicFoodSafetyEligibility('p')}`, [productId],
  );
  if (!product) throw new AppError(404, 'Sản phẩm này chưa có gian hàng để nhắn tin.');
  if (Number(product.seller_id) === Number(req.user.id)) throw new AppError(409, 'Đây là gian hàng của bạn. Hãy chọn cuộc trò chuyện với khách trong hộp thư.');
  const [result] = await pool.query(
    `INSERT INTO buyer_seller_conversations (buyer_id, seller_id, context_product_id) VALUES (?, ?, ?)
     ON DUPLICATE KEY UPDATE id = LAST_INSERT_ID(id), context_product_id = VALUES(context_product_id), updated_at = CURRENT_TIMESTAMP`,
    [req.user.id, product.seller_id, productId],
  );
  res.json(await findConversation(pool, result.insertId, req.user.id));
}));

router.post('/by-seller', asyncHandler(async (req, res) => {
  const sellerId = positiveInt(req.body.seller_id, 'seller_id');
  const [[seller]] = await pool.query(
    "SELECT sp.user_id FROM seller_profiles sp JOIN users u ON u.id=sp.user_id AND u.role='seller' AND u.is_active=1 WHERE sp.user_id = ? AND sp.status = 'approved'",
    [sellerId],
  );
  if (!seller) throw new AppError(404, 'Không tìm thấy gian hàng đang hoạt động.');
  if (Number(sellerId) === Number(req.user.id)) throw new AppError(409, 'Đây là gian hàng của bạn.');
  const [result] = await pool.query(
    `INSERT INTO buyer_seller_conversations (buyer_id, seller_id) VALUES (?, ?)
     ON DUPLICATE KEY UPDATE id = LAST_INSERT_ID(id), updated_at = CURRENT_TIMESTAMP`,
    [req.user.id, sellerId],
  );
  res.json(await findConversation(pool, result.insertId, req.user.id));
}));

router.post('/by-order', asyncHandler(async (req, res) => {
  const orderId = positiveInt(req.body.order_id, 'order_id');
  const requestedSellerId = req.body.seller_id ? positiveInt(req.body.seller_id, 'seller_id') : null;
  let buyerId; let sellerId;
  if (req.user.role === 'seller') {
    sellerId = Number(req.user.id);
    const [[order]] = await pool.query(
      `SELECT o.user_id FROM orders o WHERE o.id = ? AND EXISTS (
         SELECT 1 FROM order_items oi JOIN products p ON p.id = oi.product_id
         WHERE oi.order_id = o.id AND p.seller_id = ?
       )`, [orderId, sellerId],
    );
    if (!order) throw new AppError(404, 'Không tìm thấy đơn hàng của gian hàng này.');
    buyerId = Number(order.user_id);
  } else {
    const [[order]] = await pool.query('SELECT user_id FROM orders WHERE id = ? AND user_id = ?', [orderId, req.user.id]);
    if (!order) throw new AppError(404, 'Không tìm thấy đơn hàng.');
    buyerId = Number(req.user.id);
    if (requestedSellerId) {
      const [[item]] = await pool.query(
        'SELECT 1 FROM order_items oi JOIN products p ON p.id = oi.product_id WHERE oi.order_id = ? AND p.seller_id = ? LIMIT 1', [orderId, requestedSellerId],
      );
      if (!item) throw new AppError(400, 'Gian hàng không có trong đơn hàng này.');
      sellerId = requestedSellerId;
    } else {
      const [sellers] = await pool.query(
        `SELECT DISTINCT p.seller_id, u.name AS seller_name FROM order_items oi
         JOIN products p ON p.id = oi.product_id JOIN users u ON u.id = p.seller_id
         WHERE oi.order_id = ? AND p.seller_id IS NOT NULL ORDER BY p.seller_id`, [orderId],
      );
      if (!sellers.length) throw new AppError(404, 'Đơn hàng không có gian hàng để nhắn tin.');
      if (sellers.length > 1) return res.status(409).json({ message: 'Đơn hàng có nhiều gian hàng. Hãy chọn gian hàng cần liên hệ.', sellers });
      sellerId = Number(sellers[0].seller_id);
    }
  }
  const [result] = await pool.query(
    `INSERT INTO buyer_seller_conversations (buyer_id, seller_id, context_order_id) VALUES (?, ?, ?)
     ON DUPLICATE KEY UPDATE id = LAST_INSERT_ID(id), context_order_id = VALUES(context_order_id), updated_at = CURRENT_TIMESTAMP`,
    [buyerId, sellerId, orderId],
  );
  res.json(await findConversation(pool, result.insertId, req.user.id));
}));

router.post('/:id/read', asyncHandler(async (req, res) => {
  const id = positiveInt(req.params.id, 'conversation_id');
  const messageId = positiveInt(req.body?.message_id, 'message_id');
  const userId = req.user.id;
  await findConversation(pool, id, userId);
  await pool.query(
    `UPDATE buyer_seller_conversations c JOIN buyer_seller_messages m ON m.conversation_id = c.id AND m.id = ?
     SET c.buyer_read_message_id = IF(c.buyer_id = ?, GREATEST(c.buyer_read_message_id, m.id), c.buyer_read_message_id),
         c.seller_read_message_id = IF(c.seller_id = ?, GREATEST(c.seller_read_message_id, m.id), c.seller_read_message_id)
     WHERE c.id = ? AND m.sender_id <> ? AND (c.buyer_id = ? OR c.seller_id = ?)`,
    [messageId, userId, userId, id, userId, userId, userId],
  );
  res.json({ ok: true });
}));

router.post('/:id/presence', asyncHandler(async (req, res) => {
  const id = positiveInt(req.params.id, 'conversation_id');
  const conversation = await findConversation(pool, id, req.user.id);
  const userId = Number(req.user.id);
  await touchPresence(pool, userId);
  await pool.query('DELETE FROM buyer_seller_chat_typing_presence WHERE expires_at <= CURRENT_TIMESTAMP LIMIT 100');
  const nowTyping = req.body?.typing === true;
  if (nowTyping) {
    await pool.query(
      `INSERT INTO buyer_seller_chat_typing_presence (conversation_id, user_id, expires_at)
       VALUES (?, ?, CURRENT_TIMESTAMP + INTERVAL 5 SECOND)
       ON DUPLICATE KEY UPDATE expires_at = CURRENT_TIMESTAMP + INTERVAL 5 SECOND`, [id, userId],
    );
  } else if (req.body?.typing === false) {
    await pool.query('DELETE FROM buyer_seller_chat_typing_presence WHERE conversation_id = ? AND user_id = ?', [id, userId]);
  }
  res.json({ online: true, partner_online: Boolean(conversation.partner_online) });
}));

router.patch('/:id/notifications', asyncHandler(async (req, res) => {
  const id = positiveInt(req.params.id, 'conversation_id');
  await findConversation(pool, id, req.user.id);
  let mutedUntil = null;
  if (req.body?.muted_until) {
    const parsed = new Date(req.body.muted_until);
    const duration = parsed.getTime() - Date.now();
    if (!Number.isFinite(parsed.getTime()) || duration <= 0 || duration > 30 * 24 * 60 * 60 * 1000) {
      throw new AppError(400, 'Thời gian tắt thông báo cần nằm trong 30 ngày tới.');
    }
    mutedUntil = parsed;
  }
  await pool.query(
    `UPDATE buyer_seller_conversations SET
       buyer_chat_muted_until = IF(buyer_id = ?, ?, buyer_chat_muted_until),
       seller_chat_muted_until = IF(seller_id = ?, ?, seller_chat_muted_until)
     WHERE id = ? AND (buyer_id = ? OR seller_id = ?)`,
    [req.user.id, mutedUntil, req.user.id, mutedUntil, id, req.user.id, req.user.id],
  );
  res.json({ muted_until: mutedUntil });
}));

router.patch('/:id/pin', asyncHandler(async (req, res) => {
  const id = positiveInt(req.params.id, 'conversation_id');
  const userId = req.user.id;
  const pinned = req.body?.pinned === true;
  await findConversation(pool, id, userId);
  await pool.query(
    `UPDATE buyer_seller_conversations SET
       buyer_pinned_at = IF(buyer_id = ?, IF(?, COALESCE(buyer_pinned_at, CURRENT_TIMESTAMP), NULL), buyer_pinned_at),
       seller_pinned_at = IF(seller_id = ?, IF(?, COALESCE(seller_pinned_at, CURRENT_TIMESTAMP), NULL), seller_pinned_at)
     WHERE id = ? AND (buyer_id = ? OR seller_id = ?)`, [userId, pinned, userId, pinned, id, userId, userId],
  );
  res.json({ pinned });
}));

router.post('/:id/block', asyncHandler(async (req, res) => {
  const id = positiveInt(req.params.id, 'conversation_id');
  const conversation = await findConversation(pool, id, req.user.id);
  await pool.query('INSERT IGNORE INTO buyer_seller_blocks (blocker_id, blocked_id) VALUES (?, ?)', [req.user.id, conversation.partner_id]);
  res.json({ blocked: true });
}));

router.delete('/:id/block', asyncHandler(async (req, res) => {
  const id = positiveInt(req.params.id, 'conversation_id');
  const conversation = await findConversation(pool, id, req.user.id);
  await pool.query('DELETE FROM buyer_seller_blocks WHERE blocker_id = ? AND blocked_id = ?', [req.user.id, conversation.partner_id]);
  res.json({ blocked: false });
}));

router.post('/:id/report', asyncHandler(async (req, res) => {
  const id = positiveInt(req.params.id, 'conversation_id');
  const conversation = await findConversation(pool, id, req.user.id);
  const reasons = new Set(['spam', 'harassment', 'fraud', 'unsafe', 'other']);
  const reason = String(req.body?.reason || '');
  const details = typeof req.body?.details === 'string' ? req.body.details.trim().slice(0, 1000) : '';
  const messageId = req.body?.message_id ? positiveInt(req.body.message_id, 'message_id') : null;
  if (!reasons.has(reason)) throw new AppError(400, 'Hãy chọn lý do báo cáo hợp lệ.');
  if (messageId) {
    const [[message]] = await pool.query('SELECT id FROM buyer_seller_messages WHERE id = ? AND conversation_id = ?', [messageId, id]);
    if (!message) throw new AppError(400, 'Tin nhắn báo cáo không thuộc cuộc trò chuyện này.');
  }
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const [inserted] = await conn.query(
      'INSERT INTO buyer_seller_chat_reports (conversation_id, reporter_id, reported_user_id, message_id, reason, details) VALUES (?,?,?,?,?,?)',
      [id, req.user.id, conversation.partner_id, messageId, reason, details || null],
    );
    const [staff] = await conn.query("SELECT id FROM users WHERE role IN ('staff','manager','admin') ORDER BY id");
    for (const admin of staff) await notifyUser(conn, admin.id, {
      type: 'chat_report', title: 'Báo cáo tin nhắn mới', message: `Báo cáo #${inserted.insertId} cần được xem xét.`,
    });
    await conn.commit();
    res.status(201).json({ id: inserted.insertId, status: 'submitted' });
  } catch (error) {
    await conn.rollback();
    throw error;
  } finally { conn.release(); }
}));

router.get('/:id', asyncHandler(async (req, res) => {
  const id = positiveInt(req.params.id, 'conversation_id');
  const conversation = await findConversation(pool, id, req.user.id);
  const before = req.query.before ? positiveInt(req.query.before, 'before') : null;
  const around = req.query.around ? positiveInt(req.query.around, 'around') : null;
  const search = typeof req.query.search === 'string' ? req.query.search.trim().slice(0, 100) : '';
  if (around && search) throw new AppError(400, 'Không thể tìm kiếm và mở một vị trí tin nhắn cùng lúc.');
  const filters = [];
  const params = [req.user.id, req.user.id, req.user.id, id];
  if (before) { filters.push('m.id < ?'); params.push(before); }
  if (search) { filters.push('m.body LIKE ?'); params.push(`%${search}%`); }
  const selectMessages = `SELECT m.id, m.body, m.created_at, (m.sender_id = ?) AS outgoing,
            CASE WHEN m.sender_id = ? THEN
              m.id <= CASE WHEN c.buyer_id = ? THEN c.seller_read_message_id ELSE c.buyer_read_message_id END
              ELSE FALSE END AS is_read,
            (m.image IS NOT NULL OR ((m.attachment_data IS NOT NULL OR m.attachment_storage_key IS NOT NULL) AND m.attachment_mime LIKE 'image/%')) AS has_image,
            (m.image IS NOT NULL OR m.attachment_data IS NOT NULL OR m.attachment_storage_key IS NOT NULL) AS has_attachment,
            m.attachment_name, m.attachment_mime, m.attachment_size
     FROM buyer_seller_messages m JOIN buyer_seller_conversations c ON c.id = m.conversation_id
     WHERE m.conversation_id = ?`;
  let messages; let hasOlder;
  if (around) {
    const [[anchor]] = await pool.query('SELECT id FROM buyer_seller_messages WHERE id = ? AND conversation_id = ?', [around, id]);
    if (!anchor) throw new AppError(404, 'Không tìm thấy tin nhắn được thông báo.');
    const [older] = await pool.query(`${selectMessages} AND m.id < ? ORDER BY m.id DESC LIMIT 25`, [req.user.id, req.user.id, req.user.id, id, around]);
    const [atAndNewer] = await pool.query(`${selectMessages} AND m.id >= ? ORDER BY m.id ASC LIMIT 26`, [req.user.id, req.user.id, req.user.id, id, around]);
    messages = [...older.reverse(), ...atAndNewer];
    hasOlder = older.length === 25;
  } else {
    const [rows] = await pool.query(
      `${selectMessages}${filters.length ? ` AND ${filters.join(' AND ')}` : ''} ORDER BY m.id DESC LIMIT 51`, params,
    );
    messages = rows.slice(0, 50).reverse();
    hasOlder = rows.length > 50;
  }
  res.json({ conversation, messages, has_older: hasOlder });
}));

async function sendAttachment(req, res) {
  const id = positiveInt(req.params.id, 'conversation_id');
  const messageId = positiveInt(req.params.messageId, 'message_id');
  await findConversation(pool, id, req.user.id);
  const [[message]] = await pool.query(
    'SELECT image, attachment_data, attachment_storage_key, attachment_name, attachment_mime FROM buyer_seller_messages WHERE conversation_id = ? AND id = ?', [id, messageId],
  );
  const data = message?.attachment_storage_key
    ? await readPrivateFile(message.attachment_storage_key)
    : (message?.attachment_data || message?.image);
  if (!data) throw new AppError(404, 'Không tìm thấy tệp đính kèm.');
  const mime = message.attachment_mime || 'image/jpeg';
  const filename = (message.attachment_name || `tin-nhan-${messageId}.jpg`).replace(/[\r\n"\\]/g, '_');
  const disposition = mime.startsWith('image/') ? 'inline' : 'attachment';
  res.set('Cache-Control', 'private, no-store');
  res.set('X-Content-Type-Options', 'nosniff');
  const fallbackName = filename.replace(/[^\x20-\x7e]|["\\;]/g, '_');
  res.set('Content-Disposition', `${disposition}; filename="${fallbackName}"; filename*=UTF-8''${encodeURIComponent(filename)}`);
  res.type(mime).send(data);
}

router.get('/:id/messages/:messageId/attachment', asyncHandler(sendAttachment));
router.get('/:id/messages/:messageId/image', asyncHandler(sendAttachment));

router.post('/:id/attachment/upload-url', asyncHandler(async (req, res) => {
  const id = positiveInt(req.params.id, 'conversation_id');
  const conversation = await findConversation(pool, id, req.user.id);
  if (await blockedBetween(pool, Number(req.user.id), Number(conversation.partner_id))) {
    throw new AppError(403, 'Không thể gửi tin nhắn trong cuộc trò chuyện này.');
  }
  const upload = await createDirectUpload({
    purpose: 'chat-attachment', userId: Number(req.user.id), contextId: id,
    mimeType: String(req.body?.mime_type || '').toLowerCase(), size: Number(req.body?.size),
    maxBytes: MAX_ATTACHMENT_BYTES, allowedMimes: ALLOWED_ATTACHMENTS,
  });
  res.json(upload);
}));

router.post('/:id', asyncHandler(async (req, res) => {
  const id = positiveInt(req.params.id, 'conversation_id');
  const body = typeof req.body.body === 'string' ? req.body.body.trim() : '';
  const legacyImage = req.body.image && typeof req.body.image === 'object'
    ? { ...req.body.image, name: 'anh-dinh-kem.jpg' } : undefined;
  const attachment = safeAttachment(req.body.attachment ?? legacyImage);
  const clientMessageId = typeof req.body.client_message_id === 'string' ? req.body.client_message_id.trim() : '';
  if ((!body && !attachment) || body.length > 2000) throw new AppError(400, 'Hãy nhập tối đa 2.000 ký tự hoặc đính kèm ảnh/tệp.');
  if (clientMessageId && !/^[A-Za-z0-9_-]{12,64}$/.test(clientMessageId)) throw new AppError(400, 'Mã tin nhắn chưa hợp lệ.');
  const conn = await pool.getConnection();
  let storedKey = null;
  let pendingUploadKey = null;
  try {
    await conn.beginTransaction();
    const conversation = await findConversation(conn, id, req.user.id);
    if (await blockedBetween(conn, Number(req.user.id), Number(conversation.partner_id))) {
      throw new AppError(403, 'Không thể gửi tin nhắn trong cuộc trò chuyện này.');
    }
    if (clientMessageId) {
      const [[previous]] = await conn.query(
        'SELECT id FROM buyer_seller_messages WHERE sender_id = ? AND client_message_id = ? LIMIT 1', [req.user.id, clientMessageId],
      );
      if (previous) {
        await conn.commit();
        return res.json(await loadMessage(pool, previous.id, req.user.id));
      }
    }
    if (attachment?.uploadId) {
      const pending = await readDirectUpload({
        purpose: 'chat-attachment', userId: Number(req.user.id), contextId: id,
        uploadId: attachment.uploadId, mimeType: attachment.mimeType,
        expectedSize: attachment.size, maxBytes: MAX_ATTACHMENT_BYTES, allowedMimes: ALLOWED_ATTACHMENTS,
        validate: buffer => validAttachmentBuffer(attachment.mimeType, buffer),
      });
      attachment.buffer = pending.buffer;
      attachment.size = pending.size;
      pendingUploadKey = pending.key;
    }
    if (attachment && (!attachment.buffer?.length || attachment.size > MAX_ATTACHMENT_BYTES)) {
      throw new AppError(400, 'Tệp đính kèm không hợp lệ.');
    }
    if (attachment) storedKey = await writePrivateFile(attachment.buffer, attachment.mimeType);
    const [inserted] = await conn.query(
      `INSERT INTO buyer_seller_messages
       (conversation_id, sender_id, body, client_message_id, attachment_storage_key, attachment_name, attachment_mime, attachment_size)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [id, req.user.id, body, clientMessageId || null, storedKey,
        attachment?.name || null, attachment?.mimeType || null, attachment?.size || null],
    );
    await conn.query('UPDATE buyer_seller_conversations SET updated_at = CURRENT_TIMESTAMP WHERE id = ?', [id]);
    await conn.query('DELETE FROM buyer_seller_chat_typing_presence WHERE conversation_id = ? AND user_id = ?', [id, req.user.id]);
    const [[sender]] = await conn.query('SELECT name FROM users WHERE id = ?', [req.user.id]);
    const preview = body || (attachment?.mimeType.startsWith('image/') ? 'Đã gửi ảnh' : `Đã gửi tệp ${attachment?.name || ''}`);
    await notifyUser(conn, conversation.partner_id, {
      type: 'chat_message', title: 'Tin nhắn mới',
      message: `${sender?.name || 'Người dùng'}: ${preview}`.slice(0, 500), conversationId: id, messageId: inserted.insertId,
    });
    await conn.commit();
    if (pendingUploadKey) await deleteDirectUpload(pendingUploadKey).catch(() => {});
    res.status(201).json(await loadMessage(pool, inserted.insertId, req.user.id));
  } catch (error) {
    await conn.rollback();
    if (storedKey) await deletePrivateFile(storedKey).catch(() => {});
    if (error.code === 'ER_DUP_ENTRY' && clientMessageId) {
      const [[previous]] = await pool.query(
        'SELECT id FROM buyer_seller_messages WHERE sender_id = ? AND client_message_id = ? LIMIT 1', [req.user.id, clientMessageId],
      );
      if (previous) return res.json(await loadMessage(pool, previous.id, req.user.id));
    }
    throw error;
  } finally { conn.release(); }
}));

module.exports = router;
