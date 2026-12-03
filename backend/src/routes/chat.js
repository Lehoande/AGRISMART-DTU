const router = require('express').Router();
const pool = require('../db');
const { auth, allowRoles } = require('../middleware');
const AppError = require('../lib/AppError');
const asyncHandler = require('../lib/asyncHandler');
const { positiveInt } = require('../lib/validate');

const { parseOptionalJpeg } = require('../lib/jpeg');

router.use(auth(), allowRoles('customer', 'seller'));

async function findConversation(db, id, userId) {
  const [[entry]] = await db.query(
    `SELECT c.id, c.updated_at, u.name AS partner_name
     FROM buyer_seller_conversations c
     JOIN users u ON u.id = CASE WHEN c.buyer_id = ? THEN c.seller_id ELSE c.buyer_id END
     WHERE c.id = ? AND (c.buyer_id = ? OR c.seller_id = ?)`,
    [userId, id, userId, userId],
  );
  if (!entry) throw new AppError(404, 'Không tìm thấy cuộc trò chuyện.');
  return entry;
}

router.get('/', asyncHandler(async (req, res) => {
  const userId = req.user.id;
  const [rows] = await pool.query(
    `SELECT c.id, u.name AS partner_name, CASE WHEN m.body = '' AND m.image IS NOT NULL THEN 'Ảnh' ELSE m.body END AS last_message, c.updated_at
     FROM buyer_seller_conversations c
     JOIN users u ON u.id = CASE WHEN c.buyer_id = ? THEN c.seller_id ELSE c.buyer_id END
     LEFT JOIN buyer_seller_messages m ON m.id = (
       SELECT MAX(m2.id) FROM buyer_seller_messages m2 WHERE m2.conversation_id = c.id
     )
     WHERE c.buyer_id = ? OR c.seller_id = ?
     ORDER BY c.updated_at DESC, c.id DESC LIMIT 100`, [userId, userId, userId],
  );
  res.json(rows);
}));

router.post('/by-product', asyncHandler(async (req, res) => {
  if (req.user.role !== 'customer') {
    throw new AppError(403, 'Hãy đăng nhập bằng tài khoản người mua để bắt đầu trò chuyện từ sản phẩm.');
  }
  const productId = positiveInt(req.body.product_id, 'product_id');
  const [[product]] = await pool.query(
    `SELECT p.seller_id FROM products p
     JOIN seller_profiles s ON s.user_id = p.seller_id AND s.status = 'approved'
     WHERE p.id = ? AND p.is_active = 1`, [productId],
  );
  if (!product || Number(product.seller_id) === Number(req.user.id)) {
    throw new AppError(404, 'Sản phẩm này chưa có gian hàng để nhắn tin.');
  }
  const [result] = await pool.query(
    `INSERT INTO buyer_seller_conversations (buyer_id, seller_id) VALUES (?, ?)
     ON DUPLICATE KEY UPDATE id = LAST_INSERT_ID(id)`, [req.user.id, product.seller_id],
  );
  res.json(await findConversation(pool, result.insertId, req.user.id));
}));

router.get('/:id', asyncHandler(async (req, res) => {
  const id = positiveInt(req.params.id, 'conversation_id');
  const conversation = await findConversation(pool, id, req.user.id);
  const before = req.query.before ? positiveInt(req.query.before, 'before') : null;
  const [messages] = await pool.query(
    `SELECT id, body, created_at, (image IS NOT NULL) AS has_image, (sender_id = ?) AS outgoing
     FROM buyer_seller_messages
     WHERE conversation_id = ?${before ? ' AND id < ?' : ''} ORDER BY id DESC LIMIT 51`,
    before ? [req.user.id, id, before] : [req.user.id, id],
  );
  res.json({ conversation, messages: messages.slice(0, 50).reverse(), has_older: messages.length > 50 });
}));

router.get('/:id/messages/:messageId/image', asyncHandler(async (req, res) => {
  const id = positiveInt(req.params.id, 'conversation_id');
  const messageId = positiveInt(req.params.messageId, 'message_id');
  await findConversation(pool, id, req.user.id);
  const [[message]] = await pool.query(
    'SELECT image FROM buyer_seller_messages WHERE conversation_id = ? AND id = ?', [id, messageId],
  );
  if (!message?.image) throw new AppError(404, 'Không tìm thấy ảnh.');
  res.set('Cache-Control', 'private, no-store').type('jpeg').send(message.image);
}));

router.post('/:id', asyncHandler(async (req, res) => {
  const id = positiveInt(req.params.id, 'conversation_id');
  const body = typeof req.body.body === 'string' ? req.body.body.trim() : '';
  const image = parseOptionalJpeg(req.body.image);
  if ((!body && !image) || body.length > 2000) throw new AppError(400, 'Hãy nhập tối đa 2.000 ký tự hoặc chọn ảnh.');
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    await findConversation(conn, id, req.user.id);
    const [inserted] = await conn.query(
      'INSERT INTO buyer_seller_messages (conversation_id, sender_id, body, image) VALUES (?, ?, ?, ?)',
      [id, req.user.id, body, image ? Buffer.from(image.data, 'base64') : null],
    );
    await conn.query('UPDATE buyer_seller_conversations SET updated_at = CURRENT_TIMESTAMP WHERE id = ?', [id]);
    const [[message]] = await conn.query('SELECT id, body, created_at, (image IS NOT NULL) AS has_image, 1 AS outgoing FROM buyer_seller_messages WHERE id = ?', [inserted.insertId]);
    await conn.commit();
    res.status(201).json(message);
  } catch (error) {
    await conn.rollback();
    throw error;
  } finally {
    conn.release();
  }
}));

module.exports = router;
