const router = require('express').Router();
const pool = require('../db');
const { auth, allowRoles, BUYER_ROLES } = require('../middleware');
const AppError = require('../lib/AppError');
const asyncHandler = require('../lib/asyncHandler');
const { positiveInt } = require('../lib/validate');
const { writePrivateFile, readPrivateFile, deletePrivateFile } = require('../services/privateFileStore');
const { createDirectUpload, readDirectUpload, deleteDirectUpload } = require('../services/directUploads');
const { notifyUser } = require('../services/notificationService');

router.use(auth());
const STAFF = ['staff', 'manager', 'admin'];
const EVIDENCE_LIMIT = 10 * 1024 * 1024;
const EVIDENCE_MIMES = new Set(['image/jpeg', 'image/png', 'image/webp', 'video/mp4', 'application/pdf', 'text/plain', 'text/csv', 'application/msword', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', 'application/vnd.ms-excel', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet']);

function safeEvidenceFiles(value) {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value) || value.length > 6) throw new AppError(400, 'Có thể đính kèm tối đa 6 tệp.');
  return value.map(file => {
    const name = typeof file?.name === 'string' ? file.name.normalize('NFC').replace(/[\\/\u0000-\u001f\u007f]/g, '').trim().slice(0, 180) : '';
    const mimeType = typeof file?.mimeType === 'string' ? file.mimeType.toLowerCase().split(';')[0].trim() : '';
    const uploadId = typeof file?.upload_id === 'string' ? file.upload_id.trim() : '';
    const size = Number(file?.size);
    if (uploadId) {
      if (!name || !EVIDENCE_MIMES.has(mimeType) || !Number.isSafeInteger(size) || size < 1 || size > EVIDENCE_LIMIT) {
        throw new AppError(size > EVIDENCE_LIMIT ? 413 : 400, 'Một tệp bằng chứng không hợp lệ hoặc vượt giới hạn 10 MB.');
      }
      return { name, mimeType, uploadId, size };
    }
    const data = file?.data;
    if (!name || !EVIDENCE_MIMES.has(mimeType) || typeof data !== 'string' || !data.length || data.length % 4 || !/^[A-Za-z0-9+/]+={0,2}$/.test(data)) {
      throw new AppError(400, 'Một tệp bằng chứng không hợp lệ hoặc không được hỗ trợ.');
    }
    const buffer = Buffer.from(data, 'base64');
    if (!buffer.length || buffer.length > EVIDENCE_LIMIT) throw new AppError(413, 'Mỗi tệp bằng chứng tối đa 10 MB.');
    const starts = (...bytes) => bytes.every((byte, index) => buffer[index] === byte);
    if ((mimeType === 'image/jpeg' && !starts(0xff, 0xd8, 0xff))
        || (mimeType === 'image/png' && !starts(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a))
        || (mimeType === 'image/webp' && (buffer.toString('ascii', 0, 4) !== 'RIFF' || buffer.toString('ascii', 8, 12) !== 'WEBP'))
        || (mimeType === 'application/pdf' && buffer.toString('ascii', 0, 5) !== '%PDF-')
        || (mimeType === 'video/mp4' && buffer.toString('ascii', 4, 8) !== 'ftyp')) {
      throw new AppError(400, 'Nội dung tệp không khớp định dạng đã chọn.');
    }
    return { name, mimeType, buffer, size: buffer.length };
  });
}

function validEvidenceBuffer(mimeType, buffer) {
  const starts = (...bytes) => bytes.every((byte, index) => buffer[index] === byte);
  return !((mimeType === 'image/jpeg' && !starts(0xff, 0xd8, 0xff))
      || (mimeType === 'image/png' && !starts(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a))
      || (mimeType === 'image/webp' && (buffer.toString('ascii', 0, 4) !== 'RIFF' || buffer.toString('ascii', 8, 12) !== 'WEBP'))
      || (mimeType === 'application/pdf' && buffer.toString('ascii', 0, 5) !== '%PDF-')
      || (mimeType === 'video/mp4' && buffer.toString('ascii', 4, 8) !== 'ftyp'));
}

async function materializeEvidenceFiles(files, { userId, purpose, contextId }) {
  const pendingKeys = [];
  const resolved = [];
  try {
    for (const file of files) {
      if (!file.uploadId) {
        resolved.push(file);
        continue;
      }
      const pending = await readDirectUpload({
        purpose, userId: Number(userId), contextId, uploadId: file.uploadId,
        mimeType: file.mimeType, expectedSize: file.size, maxBytes: EVIDENCE_LIMIT,
        allowedMimes: EVIDENCE_MIMES, validate: buffer => validEvidenceBuffer(file.mimeType, buffer),
      });
      pendingKeys.push(pending.key);
      resolved.push({ name: file.name, mimeType: file.mimeType, size: pending.size, buffer: pending.buffer });
    }
    return { files: resolved, pendingKeys };
  } catch (error) {
    await Promise.all(pendingKeys.map(key => deleteDirectUpload(key).catch(() => {})));
    throw error;
  }
}

async function findComplaint(db, id, user) {
  const [[row]] = await db.query(
    `SELECT c.*, o.user_id AS buyer_id FROM complaints c JOIN orders o ON o.id = c.order_id WHERE c.id = ?`, [id],
  );
  if (!row) throw new AppError(404, 'Không tìm thấy khiếu nại.');
  if (STAFF.includes(user.role)) return row;
  if (Number(row.user_id) === Number(user.id)) return row;
  if (user.role === 'seller') {
    const [[owned]] = await db.query(`SELECT 1 FROM order_items oi JOIN products p ON p.id = oi.product_id
      WHERE oi.order_id = ? AND p.seller_id = ? AND ( ? IS NULL OR oi.product_id = ? ) LIMIT 1`,
      [row.order_id, user.id, row.product_id, row.product_id]);
    if (owned) return row;
  }
  throw new AppError(404, 'Không tìm thấy khiếu nại.');
}

router.post('/upload-url', allowRoles(...BUYER_ROLES), asyncHandler(async (req, res) => {
  const orderId = positiveInt(req.body.order_id, 'order_id');
  const productId = req.body.product_id ? positiveInt(req.body.product_id, 'product_id') : null;
  const [[order]] = await pool.query('SELECT id, status FROM orders WHERE id = ? AND user_id = ?', [orderId, req.user.id]);
  if (!order || order.status === 'cancelled') throw new AppError(404, 'Không tìm thấy đơn hợp lệ.');
  if (productId) {
    const [[item]] = await pool.query('SELECT id FROM order_items WHERE order_id = ? AND product_id = ?', [orderId, productId]);
    if (!item) throw new AppError(400, 'Sản phẩm không thuộc đơn hàng này.');
  }
  const upload = await createDirectUpload({
    purpose: 'complaint-new', userId: Number(req.user.id), contextId: orderId,
    mimeType: String(req.body.mime_type || ''), size: Number(req.body.size),
    maxBytes: EVIDENCE_LIMIT, allowedMimes: EVIDENCE_MIMES,
  });
  res.json(upload);
}));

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
    const [[item]] = await pool.query('SELECT id, product_id FROM order_items WHERE order_id = ? AND product_id = ?', [orderId, productId]);
    if (!item) throw new AppError(400, 'Sản phẩm không thuộc đơn hàng này');
  }
  const evidenceUrl = req.body.evidence_url ? String(req.body.evidence_url).trim().slice(0, 2000) : null;
  if (evidenceUrl && !/^https?:\/\//i.test(evidenceUrl)) throw new AppError(400, 'Đường dẫn bằng chứng phải bắt đầu bằng http:// hoặc https://');
  const evidenceFiles = safeEvidenceFiles(req.body.attachments);
  if (evidenceFiles.reduce((total, item) => total + item.size, 0) > 20 * 1024 * 1024) throw new AppError(413, 'Tổng dung lượng bằng chứng tối đa 20 MB.');
  const materialized = await materializeEvidenceFiles(evidenceFiles, { userId: req.user.id, purpose: 'complaint-new', contextId: orderId });
  let conn; const storedKeys = [];
  try {
    conn = await pool.getConnection();
    await conn.beginTransaction();
    const [openCases] = await conn.query(
      `SELECT id FROM complaints WHERE user_id = ? AND order_id = ? AND product_id <=> ?
       AND status IN ('submitted','investigating','needs_info','undetermined') LIMIT 1 FOR UPDATE`,
      [req.user.id, orderId, productId],
    );
    if (openCases.length) throw new AppError(409, `Bạn đã có yêu cầu #${openCases[0].id} đang được xử lý cho mặt hàng này.`);
    let conversationId = null;
    if (req.user.role === 'customer') {
      let sellerIds = [];
      if (productId) {
        const [[product]] = await conn.query('SELECT seller_id FROM products WHERE id = ?', [productId]);
        if (product?.seller_id) sellerIds = [Number(product.seller_id)];
      } else {
        const [sellers] = await conn.query(`SELECT DISTINCT p.seller_id FROM order_items oi JOIN products p ON p.id = oi.product_id
          WHERE oi.order_id = ? AND p.seller_id IS NOT NULL ORDER BY p.seller_id`, [orderId]);
        sellerIds = sellers.map(item => Number(item.seller_id));
      }
      if (sellerIds.length === 1) {
        const [thread] = await conn.query(`INSERT INTO buyer_seller_conversations (buyer_id, seller_id, context_product_id, context_order_id)
          VALUES (?, ?, ?, ?) ON DUPLICATE KEY UPDATE id = LAST_INSERT_ID(id), context_product_id = COALESCE(VALUES(context_product_id), context_product_id),
          context_order_id = VALUES(context_order_id), updated_at = CURRENT_TIMESTAMP`,
          [req.user.id, sellerIds[0], productId, orderId]);
        conversationId = Number(thread.insertId);
      }
    }
    const [result] = await conn.query(
      `INSERT INTO complaints(user_id,order_id,product_id,issue_type,description,evidence_url,priority,due_at,conversation_id)
       VALUES(?,?,?,?,?,?,'normal',DATE_ADD(NOW(), INTERVAL 3 DAY),?)`,
      [req.user.id, orderId, productId, issueType, description, evidenceUrl, conversationId]);
    const complaintId = Number(result.insertId);
    await conn.query(`INSERT INTO complaint_timeline_events (complaint_id, actor_id, event_type, status_to, note)
      VALUES (?, ?, 'created', 'submitted', 'Đã tiếp nhận yêu cầu hỗ trợ.')`, [complaintId, req.user.id]);
    for (const file of materialized.files) {
      const key = await writePrivateFile(file.buffer); storedKeys.push(key);
      await conn.query(`INSERT INTO complaint_attachments (complaint_id, uploaded_by, storage_key, file_name, mime_type, file_size)
        VALUES (?,?,?,?,?,?)`, [complaintId, req.user.id, key, file.name, file.mimeType, file.size]);
    }
    const [staff] = await conn.query("SELECT id FROM users WHERE role IN ('staff','manager','admin') ORDER BY id");
    for (const member of staff) await notifyUser(conn, member.id, {
      type: 'complaint', title: 'Khiếu nại mới', message: `Yêu cầu #${complaintId} đang chờ tiếp nhận.`, orderId,
    });
    await conn.commit();
    await Promise.all(materialized.pendingKeys.map(key => deleteDirectUpload(key).catch(() => {})));
    res.status(201).json({ id: complaintId, status: 'submitted', due_at: new Date(Date.now() + 3 * 24 * 60 * 60 * 1000), conversation_id: conversationId });
  } catch (error) {
    if (conn) await conn.rollback();
    await Promise.all(storedKeys.map(key => deletePrivateFile(key).catch(() => {})));
    await Promise.all(materialized.pendingKeys.map(key => deleteDirectUpload(key).catch(() => {})));
    throw error;
  } finally { conn?.release(); }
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
  const sellerView = req.user.role === 'seller' && req.query.view !== 'buyer';
  const [responses] = sellerView ? [ [] ] : await pool.query(
    `SELECT r.complaint_id, r.response, u.name AS seller_name
     FROM seller_complaint_responses r JOIN users u ON u.id = r.seller_id WHERE r.complaint_id IN (?)`,
    [rows.map(row => row.id)],
  );
  const ids = rows.map(row => row.id);
  const isStaff = STAFF.includes(req.user.role);
  const [events] = await pool.query(`SELECT * FROM complaint_timeline_events WHERE complaint_id IN (?) ${isStaff ? '' : 'AND internal_only = FALSE'} ORDER BY created_at, id`, [ids]);
  const [messages] = await pool.query(`SELECT m.id, m.complaint_id, m.sender_id, u.name sender_name, m.body, m.internal_only, m.created_at
    FROM complaint_messages m JOIN users u ON u.id = m.sender_id WHERE m.complaint_id IN (?) ${isStaff ? '' : 'AND m.internal_only = FALSE'} ORDER BY m.id`, [ids]);
  const [attachments] = await pool.query(`SELECT id, complaint_id, message_id, uploaded_by, file_name, mime_type, file_size, internal_only, created_at
    FROM complaint_attachments WHERE complaint_id IN (?) ${isStaff ? '' : 'AND internal_only = FALSE'} ORDER BY created_at, id`, [ids]);
  res.json(rows.map(row => {
    const { refund_reference, ...safeRow } = sellerView ? row : { ...row, refund_reference: row.refund_reference };
    return {
      ...safeRow,
      ...(sellerView ? {} : { seller_responses: responses.filter(response => response.complaint_id === row.id) }),
      timeline: events.filter(event => event.complaint_id === row.id),
      messages: messages.filter(message => message.complaint_id === row.id),
      attachments: attachments.filter(file => file.complaint_id === row.id),
    };
  }));
}));

router.get('/:id/attachments/:attachmentId', asyncHandler(async (req, res) => {
  const id = positiveInt(req.params.id, 'complaint_id');
  const attachmentId = positiveInt(req.params.attachmentId, 'attachment_id');
  const complaint = await findComplaint(pool, id, req.user);
  const [[file]] = await pool.query('SELECT * FROM complaint_attachments WHERE id = ? AND complaint_id = ?', [attachmentId, id]);
  if (!file || (file.internal_only && !STAFF.includes(req.user.role))) throw new AppError(404, 'Không tìm thấy tệp bằng chứng.');
  const data = await readPrivateFile(file.storage_key);
  const filename = String(file.file_name).replace(/[\r\n"\\]/g, '_');
  res.set('Cache-Control', 'private, no-store').set('X-Content-Type-Options', 'nosniff')
    .set('Content-Disposition', `${file.mime_type.startsWith('image/') || file.mime_type.startsWith('video/') ? 'inline' : 'attachment'}; filename="${filename.replace(/[^\x20-\x7e]|["\\;]/g, '_')}"; filename*=UTF-8''${encodeURIComponent(filename)}`)
    .type(file.mime_type).send(data);
}));

router.post('/:id/messages', asyncHandler(async (req, res) => {
  const id = positiveInt(req.params.id, 'complaint_id');
  const complaint = await findComplaint(pool, id, req.user);
  const body = typeof req.body?.body === 'string' ? req.body.body.trim() : '';
  const internalOnly = req.body?.internal_only === true;
  if (body.length < 2 || body.length > 4000) throw new AppError(400, 'Trao đổi cần từ 2 đến 4.000 ký tự.');
  if (internalOnly && !STAFF.includes(req.user.role)) throw new AppError(403, 'Chỉ nhân viên hỗ trợ được ghi chú nội bộ.');
  const [result] = await pool.query('INSERT INTO complaint_messages (complaint_id, sender_id, body, internal_only) VALUES (?,?,?,?)', [id, req.user.id, body, internalOnly]);
  await pool.query(`INSERT INTO complaint_timeline_events (complaint_id, actor_id, event_type, note, internal_only)
    VALUES (?, ?, 'message_added', ?, ?)`, [id, req.user.id, body.slice(0, 1000), internalOnly]);
  const recipients = new Set([Number(complaint.user_id)]);
  if (complaint.conversation_id) {
    const [[thread]] = await pool.query('SELECT buyer_id, seller_id FROM buyer_seller_conversations WHERE id = ?', [complaint.conversation_id]);
    if (thread) { recipients.add(Number(thread.buyer_id)); recipients.add(Number(thread.seller_id)); }
  }
  if (internalOnly) recipients.clear();
  else recipients.delete(Number(req.user.id));
  for (const recipient of recipients) await notifyUser(pool, recipient, {
    type: 'complaint_update', title: 'Cập nhật khiếu nại', message: `Yêu cầu #${id} có trao đổi mới.`, orderId: complaint.order_id,
  });
  res.status(201).json({ id: result.insertId, complaint_id: id, sender_id: req.user.id, body, internal_only: internalOnly, created_at: new Date() });
}));

router.post('/:id/evidence/upload-url', asyncHandler(async (req, res) => {
  const id = positiveInt(req.params.id, 'complaint_id');
  const complaint = await findComplaint(pool, id, req.user);
  if (['resolved', 'rejected'].includes(complaint.status)) throw new AppError(409, 'Không thể bổ sung bằng chứng cho hồ sơ đã đóng.');
  const upload = await createDirectUpload({
    purpose: 'complaint-evidence', userId: Number(req.user.id), contextId: id,
    mimeType: String(req.body.mime_type || ''), size: Number(req.body.size),
    maxBytes: EVIDENCE_LIMIT, allowedMimes: EVIDENCE_MIMES,
  });
  res.json(upload);
}));

router.post('/:id/evidence', asyncHandler(async (req, res) => {
  const id = positiveInt(req.params.id, 'complaint_id');
  const complaint = await findComplaint(pool, id, req.user);
  if (['resolved', 'rejected'].includes(complaint.status)) throw new AppError(409, 'Không thể bổ sung bằng chứng cho hồ sơ đã đóng.');
  const submittedFiles = safeEvidenceFiles(req.body?.attachments);
  if (!submittedFiles.length) throw new AppError(400, 'Chọn ít nhất một ảnh hoặc tệp bằng chứng.');
  if (submittedFiles.reduce((total, file) => total + file.size, 0) > 20 * 1024 * 1024) throw new AppError(413, 'Tổng dung lượng bằng chứng tối đa 20 MB.');
  const materialized = await materializeEvidenceFiles(submittedFiles, { userId: req.user.id, purpose: 'complaint-evidence', contextId: id });
  const files = materialized.files;
  const stored = [];
  try {
    for (const file of files) {
      const key = await writePrivateFile(file.buffer); stored.push(key);
      await pool.query(`INSERT INTO complaint_attachments (complaint_id, uploaded_by, storage_key, file_name, mime_type, file_size)
        VALUES (?,?,?,?,?,?)`, [id, req.user.id, key, file.name, file.mimeType, file.size]);
    }
    await pool.query(`INSERT INTO complaint_timeline_events (complaint_id, actor_id, event_type, note)
      VALUES (?, ?, 'evidence_added', ?)`, [id, req.user.id, `Đã bổ sung ${files.length} tệp bằng chứng.`]);
    await Promise.all(materialized.pendingKeys.map(key => deleteDirectUpload(key).catch(() => {})));
    for (const member of new Set([Number(complaint.user_id), Number(complaint.assigned_to)].filter(value => value > 0 && value !== Number(req.user.id)))) {
      await notifyUser(pool, member, { type: 'complaint_update', title: 'Bằng chứng khiếu nại mới', message: `Yêu cầu #${id} có thêm bằng chứng.`, orderId: complaint.order_id });
    }
    res.status(201).json({ attachments: files.length });
  } catch (error) {
    await Promise.all(stored.map(key => deletePrivateFile(key).catch(() => {})));
    await Promise.all(materialized.pendingKeys.map(key => deleteDirectUpload(key).catch(() => {})));
    throw error;
  }
}));

router.patch('/:id/assign', allowRoles(...STAFF), asyncHandler(async (req, res) => {
  const id = positiveInt(req.params.id, 'complaint_id');
  const assignedTo = req.body?.assigned_to === null || req.body?.assigned_to === '' ? null : positiveInt(req.body?.assigned_to, 'assigned_to');
  if (assignedTo) {
    const [[staff]] = await pool.query("SELECT id FROM users WHERE id = ? AND role IN ('staff','manager','admin')", [assignedTo]);
    if (!staff) throw new AppError(400, 'Người được giao phải là nhân viên hỗ trợ hoặc quản trị viên.');
  }
  const [[caseRow]] = await pool.query('SELECT assigned_to, order_id FROM complaints WHERE id = ?', [id]);
  if (!caseRow) throw new AppError(404, 'Không tìm thấy khiếu nại.');
  await pool.query('UPDATE complaints SET assigned_to = ? WHERE id = ?', [assignedTo, id]);
  await pool.query(`INSERT INTO complaint_timeline_events (complaint_id, actor_id, event_type, note, internal_only)
    VALUES (?, ?, 'assignment_changed', ?, TRUE)`, [id, req.user.id, assignedTo ? `Đã giao cho nhân viên #${assignedTo}.` : 'Đã bỏ phân công.']);
  res.json({ id, assigned_to: assignedTo });
}));

router.patch('/:id/priority', allowRoles(...STAFF), asyncHandler(async (req, res) => {
  const id = positiveInt(req.params.id, 'complaint_id');
  const priority = String(req.body?.priority || '');
  if (!['low', 'normal', 'high', 'urgent'].includes(priority)) throw new AppError(400, 'Mức độ ưu tiên không hợp lệ.');
  const [[caseRow]] = await pool.query('SELECT priority FROM complaints WHERE id = ?', [id]);
  if (!caseRow) throw new AppError(404, 'Không tìm thấy khiếu nại.');
  await pool.query('UPDATE complaints SET priority = ? WHERE id = ?', [priority, id]);
  await pool.query(`INSERT INTO complaint_timeline_events (complaint_id, actor_id, event_type, note, internal_only)
    VALUES (?, ?, 'priority_changed', ?, TRUE)`, [id, req.user.id, `${caseRow.priority} → ${priority}`]);
  res.json({ id, priority });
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
  const allowed = ['submitted', 'investigating', 'needs_info', 'resolved', 'rejected', 'undetermined'];
  if (!allowed.includes(req.body.status)) throw new AppError(400, 'Trạng thái khiếu nại không hợp lệ');
  const note = String(req.body.staff_note || '').trim().slice(0, 5000) || null;
  if ((req.body.status === 'needs_info' || req.body.status === 'rejected') && !note) throw new AppError(400, 'Nhập nội dung yêu cầu bổ sung hoặc lý do từ chối để người mua biết cần làm gì.');
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const [[current]] = await conn.query('SELECT status, user_id, order_id FROM complaints WHERE id = ? FOR UPDATE', [id]);
    if (!current) throw new AppError(404, 'Không tìm thấy khiếu nại.');
    const [result] = await conn.query(`UPDATE complaints c SET status = ?, staff_note = ?,
        needs_info_message = IF(? = 'needs_info', ?, NULL),
        due_at = IF(? = 'needs_info', DATE_ADD(NOW(), INTERVAL 2 DAY), due_at),
        due_reminder_sent_at = IF(? = 'needs_info', NULL, due_reminder_sent_at),
        overdue_reminder_sent_at = IF(? = 'needs_info', NULL, overdue_reminder_sent_at)
      WHERE id = ?
        AND NOT EXISTS (SELECT 1 FROM sepay_refund_jobs j WHERE j.complaint_id = c.id AND j.status IN ('queued','pending'))
        AND NOT EXISTS (SELECT 1 FROM order_item_refunds r WHERE r.complaint_id = c.id)`,
      [req.body.status, note, req.body.status, note, req.body.status, req.body.status, req.body.status, id]);
    if (!result.affectedRows && current.status !== req.body.status) throw new AppError(409, 'Không cập nhật được yêu cầu. Hồ sơ có thể đã hoàn tiền hoặc đang chờ SePay xử lý.');
    await conn.query(`INSERT INTO complaint_timeline_events (complaint_id, actor_id, event_type, status_from, status_to, note)
      VALUES (?, ?, 'status_changed', ?, ?, ?)`, [id, req.user.id, current.status, req.body.status, note || `Trạng thái: ${req.body.status}`]);
    await notifyUser(conn, current.user_id, {
      type: 'complaint_update', title: 'Trạng thái khiếu nại đã đổi',
      message: req.body.status === 'needs_info' ? `Yêu cầu #${id} cần bạn bổ sung thông tin.` : `Yêu cầu #${id}: ${req.body.status}.`, orderId: current.order_id,
    });
    await conn.commit();
  } catch (error) {
    await conn.rollback();
    throw error;
  } finally { conn.release(); }
  res.json({ id, status: req.body.status });
}));

module.exports = router;
